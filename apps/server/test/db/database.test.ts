import { beforeEach, describe, expect, it } from "vitest";
import { DocumentReference, FieldValue, Timestamp, db } from "../../src/core/db.js";
import { col } from "../../src/core/events.js";
import { resetDatabase } from "./helpers.js";

// The SQL database layer (core/db.ts, core/schema.sql).
const E = "e1";
const people = () => col(E, "participants");

beforeEach(async () => {
  await resetDatabase();
  await db.collection("events").doc(E).set({ name: "Test", tracks: ["AI"], leaderboardVisible: false, startAt: Timestamp.now() });
});

describe("rows", () => {
  it("gives back what was saved, with the same types", async () => {
    const at = Timestamp.fromMillis(1_800_000_000_123);
    await people().doc("p1").set({ name: "O'Brien; DROP TABLE users", registeredAt: at, eligibility: { result: "eligible", reason: "ok" } });
    const p = await people().doc("p1").get();
    expect(p.get("name")).toBe("O'Brien; DROP TABLE users");
    expect((p.get("registeredAt") as Timestamp).toMillis()).toBe(at.toMillis());
    expect(p.get("eligibility.result")).toBe("eligible");
    expect((await db.collection("events").doc(E).get()).data()).toMatchObject({ tracks: ["AI"], leaderboardVisible: false });
  });

  it("refuses a column that doesn't exist and a value of the wrong kind", async () => {
    await expect(async () => people().doc("p1").set({ nickname: "x" })).rejects.toThrow();
    await expect(async () => people().doc("p1").set({ registeredAt: "yesterday" })).rejects.toThrow();
    expect((await people().doc("p1").get()).exists).toBe(false);
  });

  it("deletes everything of an event with the event", async () => {
    await people().doc("p1").set({ name: "A" });
    await col(E, "announcements").doc("a1").set({ title: "Hi" });
    await col(E, "announcements").doc("a1").collection("seen").doc("p1").set({ seenAt: Timestamp.now() });
    await db.collection("events").doc(E).delete();
    expect(await people().count()).toBe(0);
    expect(await col(E, "announcements").doc("a1").collection("seen").count()).toBe(0);
  });
});

describe("queries", () => {
  it("filters, sorts and pages", async () => {
    for (const [id, name, teamId] of [["a", "Asha", "t1"], ["b", "bilal", null], ["c", "Chitra", "t1"], ["d", "Dev", null]] as const) await people().doc(id).set({ name, teamId });
    const ids = async (q: ReturnType<typeof people> | ReturnType<ReturnType<typeof people>["where"]>) => (await q.get()).docs.map((d) => d.id);
    expect(await ids(people().where("teamId", "==", "t1"))).toEqual(["a", "c"]);
    expect(await ids(people().where("teamId", "==", null))).toEqual(["b", "d"]);
    expect(await ids(people().where("name", "contains-text", "I"))).toEqual(["b", "c"]);
    const first = await people().orderBy("name", "desc").limit(1).get();
    expect(first.docs.map((d) => d.id)).toHaveLength(1);
    expect((await people().orderBy("name", "desc").startAfter(first.docs[0]!).get()).size).toBe(3);
  });
});

describe("transactions", () => {
  it("undo everything when one step fails", async () => {
    await people().doc("p1").set({ name: "A" });
    await expect(
      db.runTransaction(async (tx) => {
        tx.update(people().doc("p1") as DocumentReference, { name: "B" });
        tx.create(people().doc("p2"), { name: "C" });
        throw new Error("stop");
      }),
    ).rejects.toThrow("stop");
    expect((await people().doc("p1").get()).get("name")).toBe("A");
    expect((await people().doc("p2").get()).exists).toBe(false);
  });

  it("run one after another, so no change is lost", async () => {
    await col(E, "rooms").doc("r1").set({ name: "R", capacity: 50, occupied: 0 });
    const room = col(E, "rooms").doc("r1");
    await Promise.all(
      Array.from({ length: 25 }, () =>
        db.runTransaction(async (tx) => {
          const r = await tx.get(room);
          tx.update(room, { occupied: (r.get("occupied") as number) + 1 });
        }),
      ),
    );
    await room.update({ occupied: FieldValue.increment(1) });
    expect((await room.get()).get("occupied")).toBe(26);
  });
});
