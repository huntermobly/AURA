import { Timestamp } from "firebase-admin/firestore";
import { beforeAll, describe, expect, it } from "vitest";
import { COL } from "@hackos/shared";
import { UPLOAD_RULES } from "@hackos/shared/local";
import { col } from "../../src/core/events.js";
import { db } from "../../src/core/firebase.js";
import { enqueue, outboxId } from "../../src/core/outbox.js";
import { ensureDefaultTemplates } from "../../src/core/templates.js";
import { claimMessage, deliverQueued, recoverStaleLocks } from "../../src/messages/delivery.js";
import { api, bearer, eventBody, idTokenFromCustomToken, resetEmulators, tokenFor } from "./helpers.js";

// What replaced the online services: sign-in codes shown on screen, messages
// delivered inside the app, and files kept on this computer.

const PNG = Buffer.from("89504e470d0a1a0a0000000d49484452", "hex");
const PDF = Buffer.from("%PDF-1.4\n%%EOF\n");
const MP4 = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypisom0000")]);

let E: string;
let org: string;
let p1: string;

const outbox = (dedupeKey: string, uid = "p1") => db.collection(COL.outbox).doc(outboxId(dedupeKey, uid)).get();
const upload = (token: string | null, route: string, data: Buffer) => {
  const req = api().post(route).set("Content-Type", "application/octet-stream");
  return (token ? req.set(bearer(token)) : req).send(data);
};

beforeAll(async () => {
  await resetEmulators();
  await ensureDefaultTemplates();
  const su = await tokenFor("super1", { role: "superadmin", eventId: "*" });
  E = (await api().post("/api/admin/events").set(bearer(su)).send(eventBody())).body.id;
  org = await tokenFor("org1", { role: "organizer", eventId: E });
  p1 = await tokenFor("p1", { role: "participant", eventId: E });
  for (const uid of ["p1", "p2"]) {
    await db.collection(COL.users).doc(uid).set({ name: uid, role: "participant", eventId: E, skills: [] });
    await col(E, "participants").doc(uid).set({ name: uid, track: "AI", status: "eligible", registeredAt: Timestamp.now(), rosterVersion: 1 });
  }
});

describe("phone sign-in", () => {
  const phone = "9820011111";

  it("returns the code, refuses a wrong one and signs in with the right one", async () => {
    const asked = await api().post("/api/p/auth/otp/request").send({ phone, eventId: E });
    expect(asked.status).toBe(202);
    expect(asked.body.code).toMatch(/^\d{6}$/);
    const wrong = String((Number(asked.body.code) + 1) % 1_000_000).padStart(6, "0");
    expect((await api().post("/api/p/auth/otp/verify").send({ phone, eventId: E, code: wrong })).status).toBe(401);

    const ok = await api().post("/api/p/auth/otp/verify").send({ phone, eventId: E, code: asked.body.code });
    expect(ok.status).toBe(200);
    const me = await api().get("/api/p/me").set(bearer(await idTokenFromCustomToken(ok.body.token)));
    expect(me.status).toBe(200);
    expect(me.body.uid).toBe(ok.body.uid);
    // A code works once.
    expect((await api().post("/api/p/auth/otp/verify").send({ phone, eventId: E, code: asked.body.code })).status).toBe(401);
  });

  it("does not put the code in the message queue", async () => {
    expect((await db.collection(COL.outbox).where("template", "==", "otp").get()).size).toBe(0);
  });
});

describe("messages delivered inside the app", () => {
  const send = (dedupeKey: string, extra: Record<string, unknown> = {}) =>
    enqueue({ channel: "app", uid: "p1", template: "submission_receipt", vars: { reply: "x" }, dedupeKey, eventId: E, ...extra } as Parameters<typeof enqueue>[0]);

  it("fills in the template and shows the message to that person only", async () => {
    await db.collection(COL.templates).doc("greeting").set({ channel: "app", body: "Hello {{name}}" });
    await send("hello", { template: "greeting", vars: { name: "Asha" } });
    expect(await deliverQueued()).toBe(1);
    expect((await outbox("hello")).data()).toMatchObject({ status: "sent", text: "Hello Asha", attempts: 1 });

    const mine = await api().get("/api/p/messages").set(bearer(p1));
    expect(mine.body.map((m: { text: string }) => m.text)).toContain("Hello Asha");
    const other = await api().get("/api/p/messages").set(bearer(await tokenFor("p2", { role: "participant", eventId: E })));
    expect(other.body).toEqual([]);
    expect((await api().get("/api/p/messages")).status).toBe(401);
  });

  it("shows staff their own messages in the admin app", async () => {
    await db.collection(COL.users).doc("vol1").set({ name: "Vol", role: "volunteer", eventId: E });
    await send("task", { uid: "vol1", template: "task_reminder", vars: { title: "Water desk", dueAt: "10:30" } });
    await send("note", { uid: "vol1", template: "announcement", vars: { title: "Lunch", body: "At one" } });
    expect(await deliverQueued()).toBe(2);
    const route = `/api/admin/events/${E}/my-messages`;
    const mine = await api().get(route).set(bearer(await tokenFor("vol1", { role: "volunteer", eventId: E })));
    expect(mine.body.items.map((m: { text: string }) => m.text).sort()).toEqual(["Lunch\n\nAt one", 'Reminder: "Water desk" is due at 10:30.']);
    expect((await api().get(route).set(bearer(org))).body.items).toEqual([]);
    expect((await api().get(route).set(bearer(p1))).status).toBe(403);
  });

  it("delivers emergencies first", async () => {
    await send("normal", { priority: 1 });
    await send("urgent", { priority: 0 });
    expect(await deliverQueued(1)).toBe(1);
    expect((await outbox("urgent")).get("status")).toBe("sent");
    expect((await outbox("normal")).get("status")).toBe("queued");
    expect(await deliverQueued()).toBe(1);
  });

  it("skips a message the person turned off", async () => {
    await db.collection(COL.users).doc("p1").update({ notifications: { schedule_App: false } });
    await send("muted", { template: "schedule_changed", vars: { title: "x", time: "y", location: "" } });
    expect(await deliverQueued()).toBe(0);
    expect((await outbox("muted")).get("status")).toBe("skipped");
  });

  it("waits before trying again, and gives up after five tries", async () => {
    await send("nobody", { uid: "missing-person" });
    expect(await deliverQueued()).toBe(0);
    const first = await outbox("nobody", "missing-person");
    expect(first.data()).toMatchObject({ status: "queued", attempts: 1, lastError: "Recipient not found" });
    expect((first.get("retryAt") as Timestamp).toMillis()).toBeGreaterThan(Date.now());
    expect(await claimMessage(first)).toBe(false); // too early

    await first.ref.update({ attempts: 4, retryAt: Timestamp.fromMillis(Date.now() - 1000) });
    await deliverQueued();
    expect((await outbox("nobody", "missing-person")).data()).toMatchObject({ status: "failed", attempts: 5 });
  });

  it("only one worker gets a message, and a stopped worker's message comes back", async () => {
    await send("locked");
    const doc = await outbox("locked");
    const claims = await Promise.all([claimMessage(doc, "a"), claimMessage(doc, "b")]);
    expect(claims.filter(Boolean)).toHaveLength(1);
    expect(await recoverStaleLocks()).toBe(0);
    expect(await recoverStaleLocks(Date.now() + 3 * 60_000)).toBe(1);
    expect((await outbox("locked")).get("status")).toBe("queued");
  });
});

describe("files kept on this computer", () => {
  it("saves a photo and serves the same bytes back", async () => {
    const res = await upload(p1, "/api/p/uploads/photos?name=me.png", PNG);
    expect(res.status).toBe(201);
    expect(res.body.url).toMatch(new RegExp(`^http://localhost:3000/uploads/${E}/photos/[\\w-]+\\.png$`));
    const file = await api().get(new URL(res.body.url).pathname).buffer(true);
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("image/png");
    expect(Buffer.compare(file.body, PNG)).toBe(0);

    expect((await api().put("/api/p/profile").set(bearer(p1)).send({ photoUrl: res.body.url })).status).toBe(200);
    expect((await api().put("/api/p/profile").set(bearer(p1)).send({ photoUrl: "https://example.com/me.png" })).status).toBe(400);
  });

  it("refuses the wrong type, a renamed file, a file that is too big and people who are not signed in", async () => {
    expect((await upload(p1, "/api/p/uploads/photos?name=me.exe", PNG)).status).toBe(400);
    expect((await upload(p1, "/api/p/uploads/photos?name=me.png", Buffer.from("<script>alert(1)</script>"))).body.error).toBe("BAD_FILE");
    expect((await upload(p1, "/api/p/uploads/photos", PNG)).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(UPLOAD_RULES.photos.maxBytes)]);
    expect((await upload(p1, "/api/p/uploads/photos?name=big.png", big)).status).toBe(413);
    expect((await upload(null, "/api/p/uploads/photos?name=me.png", PNG)).status).toBe(401);
  });

  it("keeps staff folders for staff, and nobody can read outside the uploads folder", async () => {
    expect((await upload(p1, "/api/p/uploads/reward-proofs?name=a.png", PNG)).status).toBe(400);
    expect((await upload(p1, `/api/admin/events/${E}/uploads/venue?name=a.png`, PNG)).status).toBe(403);
    expect((await upload(org, `/api/admin/events/${E}/uploads/venue?name=a.png`, PNG)).status).toBe(201);
    expect((await api().get("/uploads/..%2fkeys.json")).status).toBeGreaterThanOrEqual(400);
    expect((await api().get("/uploads/")).status).toBe(404);
  });

  it("takes a submission made of local files only", async () => {
    await col(E, "teams").doc("t1").set({ name: "Team 1", leaderUid: "p1", memberUids: ["p1"], status: "forming", inviteCode: "AAAA1111" });
    await col(E, "participants").doc("p1").update({ teamId: "t1" });
    const ppt = (await upload(p1, "/api/p/uploads/submissions?name=deck.pdf", PDF)).body.url;
    const video = (await upload(p1, "/api/p/uploads/videos?name=demo.mp4", MP4)).body.url;
    const submit = (body: Record<string, unknown>) => api().post("/api/p/submissions").set(bearer(p1)).send(body);
    expect((await submit({ pptUrl: ppt, videoUrl: "https://youtu.be/dQw4w9WgXcQ", repo: "team-1" })).status).toBe(400);
    expect((await submit({ pptUrl: ppt, videoUrl: video, repo: "team-1" })).status).toBe(201);
    const saved = await api().get("/api/p/submission").set(bearer(p1));
    expect(saved.body.current).toMatchObject({ pptUrl: ppt, videoUrl: video, repo: "team-1", version: 1 });
  });

  it("the venue map and rules must be uploaded files", async () => {
    const put = (content: Record<string, unknown>) => api().put(`/api/admin/events/${E}/content`).set(bearer(org)).send(content);
    expect((await put({ rulesUrl: "https://example.com/rules.pdf" })).status).toBe(400);
    expect((await put({ map: { imageUrl: "https://example.com/map.png", markers: [] } })).status).toBe(400);
    const rules = (await upload(org, `/api/admin/events/${E}/uploads/venue?name=rules.pdf`, PDF)).body.url;
    expect((await put({ rulesUrl: rules })).status).toBe(200);
  });
});
