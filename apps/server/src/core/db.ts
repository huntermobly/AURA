/* eslint-disable @typescript-eslint/no-explicit-any -- rows are untyped until a schema parses them */
import { AsyncLocalStorage } from "node:async_hooks";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync, type SQLInputValue, type StatementSync } from "node:sqlite";
import { config } from "./config.js";

// The local SQL database: SQLite, built into Node, in one file on this computer
// (apps/server/data/aura.db). schema.sql defines the tables. This module gives
// the rest of the server a small typed way to read and write rows by path:
//
//   db.collection("events/e1/teams").where("track", "==", "Open").get()
//
// Every call becomes a prepared SQL statement, so values are never put into the
// SQL text. Field names are checked against the table's columns.

export type DocumentData = Record<string, any>;

// ---------- values ----------

/** A moment in time. Stored as milliseconds; sent to the apps as an ISO string. */
export class Timestamp {
  private constructor(private readonly ms: number) {}
  static fromMillis = (ms: number) => new Timestamp(Math.round(ms));
  static fromDate = (d: Date) => new Timestamp(d.getTime());
  static now = () => new Timestamp(Date.now());
  get seconds() {
    return Math.floor(this.ms / 1000);
  }
  get nanoseconds() {
    return (this.ms - this.seconds * 1000) * 1e6;
  }
  toMillis() {
    return this.ms;
  }
  toDate() {
    return new Date(this.ms);
  }
  toJSON() {
    return this.toDate().toISOString();
  }
}

/** A change worked out from the stored value when the write runs, e.g. "add one". */
export class FieldValue {
  private constructor(
    readonly kind: "now" | "increment" | "union" | "remove" | "delete",
    readonly args: any[] = [],
  ) {}
  static serverTimestamp = () => new FieldValue("now");
  static increment = (n: number) => new FieldValue("increment", [n]);
  static arrayUnion = (...items: any[]) => new FieldValue("union", items);
  static arrayRemove = (...items: any[]) => new FieldValue("remove", items);
  static delete = () => new FieldValue("delete");

  apply(old: any): any {
    const list: any[] = Array.isArray(old) ? old : [];
    const same = (a: any, b: any) => JSON.stringify(a) === JSON.stringify(b);
    switch (this.kind) {
      case "now":
        return Timestamp.now();
      case "increment":
        return (typeof old === "number" ? old : 0) + this.args[0];
      case "union":
        return [...list, ...this.args.filter((a) => !list.some((x) => same(x, a)))];
      case "remove":
        return list.filter((x) => !this.args.some((a) => same(x, a)));
      case "delete":
        return undefined;
    }
  }
}

const isMap = (v: unknown): v is DocumentData =>
  typeof v === "object" && v !== null && Object.getPrototypeOf(v) === Object.prototype;

/** Copies a value, resolving dates and FieldValues and dropping undefined. */
function clean(v: any, old?: any): any {
  if (v instanceof FieldValue) return clean(v.apply(old));
  if (v instanceof Date) return Timestamp.fromDate(v);
  if (Array.isArray(v)) return v.map((x) => clean(x) ?? null);
  if (!isMap(v)) return v;
  const out: DocumentData = {};
  for (const [k, x] of Object.entries(v)) {
    const c = clean(x, isMap(old) ? old[k] : undefined);
    if (c !== undefined) out[k] = c;
  }
  return out;
}

/** Combines maps key by key; anything else is replaced. */
function merge(old: any, next: any): any {
  if (!isMap(next)) return clean(next, old);
  const out: DocumentData = isMap(old) ? { ...old } : {};
  for (const [k, v] of Object.entries(next)) {
    const m = merge(out[k], v);
    if (m === undefined) delete out[k];
    else out[k] = m;
  }
  return out;
}

const readPath = (data: any, path: string): any => path.split(".").reduce((v, k) => v?.[k], data);

function writePath(data: DocumentData, path: string, value: any) {
  const keys = path.split(".");
  const last = keys.pop()!;
  let at = data;
  for (const k of keys) at = at[k] = isMap(at[k]) ? { ...at[k] } : {};
  const v = clean(value, at[last]);
  if (v === undefined) delete at[last];
  else at[last] = v;
}

// Timestamps inside JSON columns are kept apart from plain numbers.
const TS_KEY = "$ts";
const toJson = (v: any): any =>
  v instanceof Timestamp
    ? { [TS_KEY]: v.toMillis() }
    : Array.isArray(v)
      ? v.map(toJson)
      : isMap(v)
        ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toJson(x)]))
        : v;
const fromJson = (text: string) =>
  JSON.parse(text, (_k, v) => (isMap(v) && typeof v[TS_KEY] === "number" ? Timestamp.fromMillis(v[TS_KEY]) : v));

// ---------- the database file ----------

/** Error codes for writes, so callers can tell "already there" from a real failure. */
export const ALREADY_EXISTS = 6;
export const NOT_FOUND = 5;
class DbError extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

const file = config.isTest ? ":memory:" : join(config.dataDir, "aura.db");
if (!config.isTest) mkdirSync(config.dataDir, { recursive: true });
const sql = new DatabaseSync(file);
sql.exec("PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 10000;");
sql.exec(readFileSync(new URL("./schema.sql", import.meta.url), "utf8"));

const statements = new Map<string, StatementSync>();
function prepare(text: string) {
  let s = statements.get(text);
  if (!s) statements.set(text, (s = sql.prepare(text)));
  return s;
}

const FITS = {
  TEXT: (v: unknown) => typeof v === "string",
  INTEGER: (v: unknown) => Number.isInteger(v),
  REAL: (v: unknown) => typeof v === "number",
  BOOLEAN: (v: unknown) => typeof v === "boolean",
  TIMESTAMP: (v: unknown) => v instanceof Timestamp,
  JSON: () => true,
  /** A value inside a JSON column. */
  ANY: () => true,
};
type ColumnType = keyof typeof FITS;
interface Table {
  name: string;
  /** Data columns, without the keys. */
  columns: Map<string, ColumnType>;
}
const KEYS = ["event_id", "parent_id", "id"];
const tables = new Map<string, Table>();
for (const { name } of sql.prepare("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]) {
  const columns = sql.prepare(`PRAGMA table_info("${name}")`).all() as { name: string; type: string }[];
  tables.set(name, { name, columns: new Map(columns.filter((c) => !KEYS.includes(c.name)).map((c) => [c.name, c.type as ColumnType])) });
}

/** Lists inside one event row's child, e.g. events/e1/circles/c1/messages. */
const NESTED: Record<string, string> = {
  "announcements/seen": "announcementSeen",
  "submissions/versions": "submissionVersions",
  "circles/messages": "circleMessages",
};

/** Finds the table for a collection path, and the key values the path fixes. */
function locate(path: string): { table: Table; keys: [string, string][] } {
  const p = path.split("/");
  let name: string | undefined;
  let keys: [string, string][] = [];
  if (p.length === 1) name = p[0];
  else if (p[0] === "events" && p.length === 3) [name, keys] = [p[2], [["event_id", p[1]!]]];
  else if (p[0] === "events" && p.length === 5) [name, keys] = [NESTED[`${p[2]}/${p[4]}`], [["event_id", p[1]!], ["parent_id", p[3]!]]];
  const table = name ? tables.get(name) : undefined;
  if (!table) throw new Error(`No table for "${path}"`);
  return { table, keys };
}

function encode(type: ColumnType, v: any): SQLInputValue {
  if (v === undefined || v === null) return null;
  if (!FITS[type](v)) throw new Error(`Can't store ${JSON.stringify(v)} in a ${type} column`);
  if (type === "JSON") return JSON.stringify(toJson(v));
  if (v instanceof Timestamp) return v.toMillis();
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string" || typeof v === "number") return v;
  throw new Error(`Can't compare with ${JSON.stringify(v)}`);
}

function decode(table: Table, row: Record<string, any>): DocumentData {
  const data: DocumentData = {};
  for (const [name, type] of table.columns) {
    const v = row[name];
    if (v === null || v === undefined) continue;
    data[name] = type === "JSON" ? fromJson(v) : type === "BOOLEAN" ? v === 1 : type === "TIMESTAMP" ? Timestamp.fromMillis(v) : v;
  }
  return data;
}

// ---------- one write at a time ----------

const insideTransaction = new AsyncLocalStorage<true>();
let queue: Promise<unknown> = Promise.resolve();

/** Runs after every write that was already waiting, so a transaction's reads stay true until it saves. */
function exclusive<T>(fn: () => T | Promise<T>): Promise<T> {
  if (insideTransaction.getStore()) return Promise.resolve().then(fn);
  const run = queue.then(fn);
  queue = run.catch(() => {});
  return run;
}

/** Runs the statements as one SQL transaction: all of them are saved, or none. */
function atomically<T>(fn: () => T): T {
  sql.exec("BEGIN IMMEDIATE");
  try {
    const result = fn();
    sql.exec("COMMIT");
    return result;
  } catch (err) {
    if (sql.isTransaction) sql.exec("ROLLBACK");
    throw err;
  }
}

// ---------- rows ----------

export interface SetOptions {
  merge?: boolean;
}

export class DocumentReference {
  readonly id: string;
  constructor(readonly path: string) {
    this.id = path.slice(path.lastIndexOf("/") + 1);
    if (!this.id) throw new Error(`Missing ID in "${path}"`);
  }
  private get where() {
    const { table, keys } = locate(this.path.slice(0, this.path.lastIndexOf("/")));
    return { table, keys: [...keys, ["id", this.id] as [string, string]] };
  }
  collection(name: string) {
    return new CollectionReference(`${this.path}/${name}`);
  }

  readNow(): DocumentSnapshot {
    const { table, keys } = this.where;
    const row = prepare(`SELECT * FROM "${table.name}" WHERE ${keys.map(([k]) => `${k} = ?`).join(" AND ")}`).get(...keys.map(([, v]) => v));
    return new DocumentSnapshot(this, row ? decode(table, row) : undefined);
  }
  private save(data: DocumentData) {
    const { table, keys } = this.where;
    for (const k of Object.keys(data)) if (!table.columns.has(k)) throw new Error(`Table ${table.name} has no column "${k}"`);
    const columns = [...table.columns.keys()];
    const names = [...keys.map(([k]) => k), ...columns].map((c) => `"${c}"`);
    prepare(
      `INSERT INTO "${table.name}" (${names.join(", ")}) VALUES (${names.map(() => "?").join(", ")})
       ON CONFLICT (${keys.map(([k]) => k).join(", ")}) DO UPDATE SET ${columns.map((c) => `"${c}" = excluded."${c}"`).join(", ")}`,
    ).run(...keys.map(([, v]) => v), ...columns.map((c) => encode(table.columns.get(c)!, data[c])));
  }
  setNow(data: DocumentData, opts?: SetOptions) {
    this.save(merge(opts?.merge ? this.readNow().data() : undefined, data));
  }
  createNow(data: DocumentData) {
    if (this.readNow().exists) throw new DbError(ALREADY_EXISTS, `${this.path} already exists`);
    this.setNow(data);
  }
  updateNow(changes: DocumentData) {
    const old = this.readNow();
    if (!old.exists) throw new DbError(NOT_FOUND, `${this.path} doesn't exist`);
    const data = { ...old.data() };
    for (const [path, v] of Object.entries(changes)) if (v !== undefined) writePath(data, path, v);
    this.save(data);
  }
  deleteNow() {
    const { table, keys } = this.where;
    prepare(`DELETE FROM "${table.name}" WHERE ${keys.map(([k]) => `${k} = ?`).join(" AND ")}`).run(...keys.map(([, v]) => v));
  }

  async get() {
    return this.readNow();
  }
  /** Replaces the row, or with `merge` changes only the given fields. */
  set(data: DocumentData, opts?: SetOptions) {
    return exclusive(() => this.setNow(data, opts));
  }
  /** Fails with ALREADY_EXISTS when the row is there. */
  create(data: DocumentData) {
    return exclusive(() => this.createNow(data));
  }
  /** Changes some fields; "a.b" reaches inside a JSON column. Fails with NOT_FOUND when the row is missing. */
  update(changes: DocumentData) {
    return exclusive(() => this.updateNow(changes));
  }
  delete() {
    return exclusive(() => this.deleteNow());
  }
}

export class DocumentSnapshot {
  constructor(
    readonly ref: DocumentReference,
    private readonly row: DocumentData | undefined,
  ) {}
  get id() {
    return this.ref.id;
  }
  get exists() {
    return this.row !== undefined;
  }
  data(): DocumentData | undefined {
    return this.row && { ...this.row };
  }
  get(path: string): any {
    return readPath(this.row, path);
  }
}
/** A row from a query, so its data is always there. */
export interface QueryDocumentSnapshot extends DocumentSnapshot {
  data(): DocumentData;
}

export class QuerySnapshot {
  constructor(readonly docs: QueryDocumentSnapshot[]) {}
  get size() {
    return this.docs.length;
  }
  get empty() {
    return this.docs.length === 0;
  }
}

// ---------- queries ----------

type Operator = "==" | "!=" | "<" | "<=" | ">" | ">=" | "in" | "array-contains" | "contains-text";
type Direction = "asc" | "desc";
interface QueryState {
  wheres: { text: string; values: SQLInputValue[] }[];
  orders: { field: string; dir: Direction }[];
  max?: number;
}
/** The row's own ID as a field, for ordering. */
export const ID = "id";

export class Query {
  constructor(
    readonly path: string,
    private readonly state: QueryState = { wheres: [], orders: [] },
  ) {}
  private with(change: Partial<QueryState>) {
    return new Query(this.path, { ...this.state, ...change });
  }

  /** A field as SQL: a column, or a value inside a JSON column. */
  private field(path: string): { text: string; type: ColumnType } {
    if (path === ID) return { text: `"id"`, type: "TEXT" };
    const { table } = locate(this.path);
    const [column, ...rest] = path.split(".");
    const type = table.columns.get(column!);
    if (!type || !/^[\w.-]+$/.test(path)) throw new Error(`Table ${table.name} has no column "${path}"`);
    if (!rest.length) return { text: `"${column}"`, type };
    return { text: `json_extract("${column}", '$.${rest.join(".")}')`, type: "ANY" };
  }

  where(path: string, op: Operator, value: unknown): Query {
    const f = this.field(path);
    const add = (text: string, values: unknown[]) =>
      this.with({ wheres: [...this.state.wheres, { text, values: values.map((v) => encode(f.type === "JSON" ? "ANY" : f.type, clean(v))) }] });
    if (value === null) return add(`${f.text} IS ${op === "!=" ? "NOT " : ""}NULL`, []);
    switch (op) {
      case "in": {
        const list = value as unknown[];
        return list.length ? add(`${f.text} IN (${list.map(() => "?").join(", ")})`, list) : add("0", []);
      }
      case "array-contains":
        return add(`EXISTS (SELECT 1 FROM json_each(${f.text}) WHERE json_each.value = ?)`, [value]);
      case "contains-text":
        return add(`instr(lower(${f.text}), lower(?)) > 0`, [value]);
      default:
        return add(`${f.text} ${op === "==" ? "=" : op} ?`, [value]);
    }
  }
  orderBy(path: string, dir: Direction = "asc") {
    this.field(path);
    return this.with({ orders: [...this.state.orders, { field: path, dir }] });
  }
  limit(max: number) {
    return this.with({ max });
  }

  /** The given order, with the ID last so that rows with equal values keep a fixed order. */
  private get order() {
    const { orders } = this.state;
    return orders.some((o) => o.field === ID) ? orders : [...orders, { field: ID, dir: orders.at(-1)?.dir ?? ("asc" as const) }];
  }
  /** Continues after this row in the query's order. */
  startAfter(row: DocumentSnapshot) {
    const keys = this.order.map((o) => ({ ...this.field(o.field), dir: o.dir, value: o.field === ID ? row.id : row.get(o.field) }));
    // (a, b) after (x, y) means: a after x, or a = x and b after y.
    const parts = keys.map((k, i) => [...keys.slice(0, i).map((e) => `${e.text} IS ?`), `${k.text} ${k.dir === "asc" ? ">" : "<"} ?`].join(" AND "));
    const values = keys.flatMap((_, i) => keys.slice(0, i + 1).map((k) => encode(k.type, k.value)));
    return this.with({ wheres: [...this.state.wheres, { text: `(${parts.map((p) => `(${p})`).join(" OR ")})`, values }] });
  }

  private filter() {
    const { keys } = locate(this.path);
    const all = [...keys.map(([k, v]) => ({ text: `${k} = ?`, values: [v] as SQLInputValue[] })), ...this.state.wheres];
    return { text: all.length ? ` WHERE ${all.map((w) => w.text).join(" AND ")}` : "", values: all.flatMap((w) => w.values) };
  }
  readNow(): QuerySnapshot {
    const { table } = locate(this.path);
    const { text, values } = this.filter();
    const order = this.order.map((o) => `${this.field(o.field).text} ${o.dir}`).join(", ");
    const limit = this.state.max === undefined ? "" : ` LIMIT ${Math.max(0, Math.floor(this.state.max))}`;
    const rows = prepare(`SELECT * FROM "${table.name}"${text} ORDER BY ${order}${limit}`).all(...values);
    return new QuerySnapshot(
      rows.map((r) => new DocumentSnapshot(new DocumentReference(`${this.path}/${r.id as string}`), decode(table, r)) as QueryDocumentSnapshot),
    );
  }
  async get() {
    return this.readNow();
  }
  /** How many rows match. */
  async count(): Promise<number> {
    const { table } = locate(this.path);
    const { text, values } = this.filter();
    return prepare(`SELECT count(*) AS n FROM "${table.name}"${text}`).get(...values)!.n as number;
  }
}

/** 20 random letters and digits. */
const newId = () => {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  return [...randomBytes(20)].map((b) => alphabet[b % alphabet.length]).join("");
};

export class CollectionReference extends Query {
  doc(id = newId()) {
    return new DocumentReference(`${this.path}/${id}`);
  }
  async add(data: DocumentData) {
    const ref = this.doc();
    await ref.create(data);
    return ref;
  }
}

// ---------- several writes together ----------

/** Collects writes. Nothing is saved until they are committed together. */
class Writes {
  protected ops: (() => void)[] = [];
  set(ref: DocumentReference, data: DocumentData, opts?: SetOptions) {
    this.ops.push(() => ref.setNow(data, opts));
    return this;
  }
  create(ref: DocumentReference, data: DocumentData) {
    this.ops.push(() => ref.createNow(data));
    return this;
  }
  update(ref: DocumentReference, changes: DocumentData) {
    this.ops.push(() => ref.updateNow(changes));
    return this;
  }
  delete(ref: DocumentReference) {
    this.ops.push(() => ref.deleteNow());
    return this;
  }
  applyNow() {
    if (this.ops.length) atomically(() => this.ops.forEach((op) => op()));
  }
}

export class WriteBatch extends Writes {
  commit() {
    return exclusive(() => this.applyNow());
  }
}

/** Reads see the database as it was before the transaction; its writes are saved together at the end. */
export class Transaction extends Writes {
  get(target: DocumentReference): Promise<DocumentSnapshot>;
  get(target: Query): Promise<QuerySnapshot>;
  async get(target: DocumentReference | Query) {
    if (this.ops.length) throw new Error("A transaction must read before it writes");
    return target.readNow();
  }
  getAll(...refs: DocumentReference[]) {
    return Promise.all(refs.map((r) => this.get(r)));
  }
}

export const db = {
  collection: (path: string) => new CollectionReference(path),
  doc: (path: string) => new DocumentReference(path),
  getAll: async (...refs: DocumentReference[]) => refs.map((r) => r.readNow()),
  batch: () => new WriteBatch(),
  /** No other write can happen between the transaction's reads and its writes. */
  runTransaction: <T>(fn: (tx: Transaction) => Promise<T>): Promise<T> =>
    exclusive(async () => {
      const tx = new Transaction();
      const result = await insideTransaction.run(true, () => fn(tx));
      tx.applyNow();
      return result;
    }),
  /** Adds rows that aren't there yet and leaves the others alone. Returns the paths that were added. */
  createMissing: (rows: { ref: DocumentReference; data: DocumentData }[]): Promise<Set<string>> =>
    exclusive(() =>
      atomically(() => {
        const added = new Set<string>();
        for (const { ref, data } of rows) {
          if (ref.readNow().exists) continue;
          ref.setNow(data);
          added.add(ref.path);
        }
        return added;
      }),
    ),
  /** Empties every table. */
  wipe: () =>
    exclusive(() =>
      atomically(() => {
        sql.exec("PRAGMA defer_foreign_keys = ON");
        for (const name of tables.keys()) sql.exec(`DELETE FROM "${name}"`);
      }),
    ),
  /** True when the database file can be read. */
  isOpen: () => {
    try {
      return prepare("SELECT 1 AS ok").get()?.ok === 1;
    } catch {
      return false;
    }
  },
  close: () => {
    if (sql.isOpen) sql.close();
  },
};
