import { beforeAll, describe, expect, it } from "vitest";
import { COL } from "@aura/shared";
import { startSession } from "../../src/core/accounts.js";
import { Timestamp, db } from "../../src/core/db.js";
import { col } from "../../src/core/events.js";
import { matchTravelCircles } from "../../src/participant/circles.js";
import { sendMentorReminders } from "../../src/participant/jobs.js";
import { api, bearer, eventBody, outboxFor, resetDatabase, tokenFor } from "./helpers.js";

// The rules of the student app: what people can and can't do, each checked
// through its route.
let E: string;
let org: string;
const MIN = 60_000;
const inMs = (ms: number) => Timestamp.fromMillis(Date.now() + ms);

async function person(uid: string, extra: Record<string, unknown> = {}, skills: string[] = []) {
  await db.collection(COL.users).doc(uid).set({ name: uid, role: "participant", eventId: E, skills });
  await col(E, "participants").doc(uid).set({ name: uid, track: "AI", status: "eligible", eligibility: { result: "eligible", reason: "ok" }, registeredAt: Timestamp.now(), ...extra });
  return startSession(uid);
}
const send = (method: "get" | "post" | "put" | "delete", token: string, route: string, body?: Record<string, unknown>) => {
  const req = api()[method](`/api/p${route}`).set(bearer(token));
  return method === "get" ? req : req.send(body ?? {});
};
const row = async (name: Parameters<typeof col>[1], id: string) => col(E, name).doc(id).get();

beforeAll(async () => {
  await resetDatabase();
  const su = await tokenFor("super1", { role: "superadmin", eventId: "*" });
  E = (await api().post("/api/admin/events").set(bearer(su)).send(eventBody({ teamMax: 3 }))).body.id;
  org = await tokenFor("org1", { role: "organizer", eventId: E });
});

describe("registration and profile", () => {
  const form = { name: "Reg", email: "reg@x.test", college: "Comet College", year: 5, city: "Mumbai", skills: ["ML", "ml", " React "], track: "AI" };

  it("takes known tracks only and keeps one of each skill", async () => {
    const token = await tokenFor("reg", { role: "participant", eventId: E });
    expect((await send("put", token, "/registration", { ...form, track: "Space" })).status).toBe(400);
    expect((await send("put", token, "/registration", form)).status).toBe(201);
    const me = await send("get", token, "/me");
    expect(me.body.profile).toMatchObject({ skills: ["ML", "React"], year: 5, email: "reg@x.test" });
  });

  it("frees the old address when someone changes their email", async () => {
    const other = await person("mail2");
    expect((await send("put", other, "/profile", { email: "reg@x.test" })).status).toBe(409);
    const reg = await startSession("reg");
    expect((await send("put", reg, "/profile", { email: "reg.new@x.test" })).status).toBe(200);
    expect((await send("put", other, "/profile", { email: "reg@x.test" })).status).toBe(200);
  });

  it("a team member's track follows the team", async () => {
    await col(E, "teams").doc("tt").set({ name: "TT", inviteCode: "TTTT0000", leaderUid: "track1", memberUids: ["track1"], track: "AI", status: "forming" });
    const token = await person("track1", { teamId: "tt" });
    expect((await send("put", token, "/profile", { track: "Open" })).status).toBe(409);
  });

  it("says when the track's next problem comes out", async () => {
    const token = await person("prob1");
    expect((await send("get", token, "/event")).body.problemsReleaseAt).toBeNull();
    const releaseAt = inMs(60 * MIN).toDate().toISOString();
    await api().post(`/api/admin/events/${E}/problems`).set(bearer(org)).send({ track: "AI", title: "P", body: "B", releaseAt });
    expect((await send("get", token, "/event")).body.problemsReleaseAt).toBe(releaseAt);
    expect((await send("get", token, "/problems")).body).toEqual([]);
  });
});

describe("teams", () => {
  it("a rejected person can't make or join a team, or book a slot", async () => {
    const token = await person("rej", { status: "rejected", eligibility: { result: "rejected", reason: "Year 6" } });
    await col(E, "teams").doc("open").set({ name: "Open", inviteCode: "OPEN0000", leaderUid: "lead", memberUids: ["lead"], track: "AI", status: "forming" });
    await col(E, "slots").doc("next").set({ startAt: inMs(60 * MIN), endAt: inMs(120 * MIN), capacity: 5, booked: 0 });
    for (const [route, body] of [["/teams", { name: "Nope" }], ["/teams/join", { inviteCode: "OPEN0000" }], ["/team-requests", { type: "join", teamId: "open" }], ["/slots/next/book", {}]] as const) {
      expect([403, 409], route).toContain((await send("post", token, route, body)).status);
    }
    expect((await row("slots", "next")).get("booked")).toBe(0);
  });

  it("the last person to leave takes the leader role with them", async () => {
    const token = await person("solo");
    const made = await send("post", token, "/teams", { name: "Solo" });
    expect(made.status).toBe(201);
    expect((await send("post", token, "/teams/leave")).status).toBe(204);
    const team = await row("teams", made.body.id);
    expect(team.exists ? (team.get("leaderUid") ?? null) : null).toBeNull();
  });

  it("invites only people who can still join, once, and shows them the team's name", async () => {
    const lead = await person("lead", { teamId: "open" });
    const guest = await person("guest");
    await person("taken", { teamId: "tt" });
    await person("quit", { withdrawnAt: Timestamp.now() });
    const invite = (toUid: string) => send("post", lead, "/teams/open/invitations", { toUid });
    expect((await invite("taken")).status).toBe(409);
    expect((await invite("quit")).status).toBe(404);
    expect((await invite("nobody")).status).toBe(404);
    expect((await invite("guest")).status).toBe(201);
    expect((await invite("guest")).status).toBe(409);
    const [inv] = (await send("get", guest, "/team")).body.invitations;
    expect(inv).toMatchObject({ teamId: "open", teamName: "Open" });
    expect((await send("post", guest, `/invitations/${inv.id}/accept`)).status).toBe(200);
    expect((await row("teams", "open")).get("memberUids")).toEqual(["lead", "guest"]);
  });

  it("suggests people who are free, best fit first", async () => {
    const token = await person("seeker", {}, ["react"]);
    await person("fit", {}, ["Python", "ML"]);
    await person("gone", { withdrawnAt: Timestamp.now() }, ["Go", "Rust", "C"]);
    const uids = (await send("get", token, "/matching")).body.suggestions.map((s: { uid: string }) => s.uid);
    expect(uids).toContain("fit");
    for (const no of ["gone", "rej", "lead", "seeker"]) expect(uids).not.toContain(no);
  });

  it("refuses a request about a team that doesn't exist", async () => {
    expect((await send("post", await startSession("seeker"), "/team-requests", { type: "join", teamId: "nope" })).status).toBe(404);
  });
});

describe("submissions", () => {
  it("two teammates submitting together get versions 1 and 2, and the whole team gets both receipts", async () => {
    const members = ["s1", "s2", "s3"];
    await col(E, "teams").doc("sub").set({ name: "Sub", inviteCode: "SUBS0000", leaderUid: "s1", memberUids: members, track: "AI", status: "locked" });
    const [a, b] = await Promise.all(members.map((m) => person(m, { teamId: "sub" })));
    const file = (folder: string, name: string) => `http://localhost:3000/uploads/${E}/${folder}/${name}`;
    const submit = (t: string) => send("post", t, "/submissions", { pptUrl: file("submissions", "deck.pdf"), videoUrl: file("videos", "demo.mp4"), repo: "sub" });
    const both = await Promise.all([submit(a!), submit(b!)]);
    expect(both.map((r) => r.body.version).sort()).toEqual([1, 2]);
    expect((await send("get", a!, "/submission")).body.versions).toHaveLength(2);
    for (const m of members) {
      expect((await outboxFor(m)).filter((x) => x.template === "submission_receipt")).toHaveLength(2);
      expect((await row("participants", m)).get("status")).toBe("submitted");
    }
  });
});

describe("arrival and travel", () => {
  it("a slot that has ended can't be booked", async () => {
    await col(E, "slots").doc("past").set({ startAt: inMs(-120 * MIN), endAt: inMs(-60 * MIN), capacity: 5, booked: 0 });
    const token = await person("slot1");
    expect((await send("post", token, "/slots/past/book")).status).toBe(409);
    expect((await send("post", token, "/slots/next/book")).status).toBe(200);
  });

  it("people from the same area share a circle; someone who leaves stays out until they ask again", async () => {
    const plan = { city: "Thane", route: "Thane to venue", mode: "train", departAt: inMs(60 * MIN).toDate().toISOString(), arriveAt: inMs(180 * MIN).toDate().toISOString() };
    const [a, b] = [await person("trip1"), await person("trip2")];
    expect((await send("put", a, "/travel", { ...plan, arriveAt: plan.departAt })).status).toBe(400);
    await send("put", a, "/travel", plan);
    const { circleId } = (await send("put", b, "/travel", plan)).body;
    expect(circleId).toBeTruthy();
    expect((await send("post", a, "/circles/no-such-circle/leave")).status).toBe(404);
    expect((await send("post", a, `/circles/${circleId}/leave`)).status).toBe(204);
    await matchTravelCircles(E);
    expect((await send("get", a, "/circles")).body).toEqual([]);
    await send("post", a, "/circles/rematch");
    expect((await send("get", a, "/circles")).body).toHaveLength(1);
  });
});

describe("event day", () => {
  it("reminds a team once before a mentor session, whatever minute the job runs", async () => {
    await col(E, "mentorSlots").doc("ms1").set({ mentorUid: "mentor", startAt: inMs(7 * MIN + 23_000), endAt: inMs(22 * MIN), status: "booked", teamId: "sub" });
    await sendMentorReminders(E);
    await sendMentorReminders(E, Date.now() + MIN);
    const reminders = (await outboxFor("s3")).filter((m) => /mentor session/.test((m.vars as { reply?: string }).reply ?? ""));
    expect(reminders).toHaveLength(1);
  });

  it("a help request can't name a room that doesn't exist", async () => {
    const token = await startSession("s1");
    expect((await send("post", token, "/tickets", { text: "Wi-Fi", roomId: "nope" })).status).toBe(400);
    expect((await send("post", token, "/tickets", { text: "Wi-Fi" })).status).toBe(201);
  });

  it("nobody can confirm a prize that has no winner", async () => {
    await col(E, "rewards").doc("none").set({ prize: "Mug", type: "goods", status: "delivered", dueAt: inMs(MIN), history: [] });
    expect((await send("post", await person("noteam"), "/rewards/none/confirm")).status).toBe(403);
  });
});

describe("connections", () => {
  it("needs two different people, and asking back accepts", async () => {
    const [a, b] = [await person("c1"), await person("c2")];
    const ask = (token: string, toUid: string) => send("post", token, "/connections", { toUid });
    expect((await ask(a, "c1")).status).toBe(400);
    expect((await ask(a, "nobody")).status).toBe(404);
    expect((await ask(a, "c2")).body.status).toBe("pending");
    expect((await ask(a, "c2")).status).toBe(409);
    expect((await ask(b, "c1")).body.status).toBe("accepted");
    expect((await ask(a, "c2")).status).toBe(409);
    expect((await send("get", a, "/connections")).body).toHaveLength(1);
  });
});
