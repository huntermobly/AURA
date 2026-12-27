import { beforeAll, describe, expect, it } from "vitest";
import { COL, DOC } from "@aura/shared";
import { DEMO_LOGINS, isLocalUploadUrl } from "@aura/shared/local";
import { FieldValue, Timestamp, db } from "../../src/core/db.js";
import { seed, type SeedSummary } from "../../../../scripts/lib/seed-data.js";
import { rebalanceDueSlots } from "../../src/admin/allotment/allotment.service.js";

import { runEligibility } from "../../src/admin/eligibility/engine.js";
import { detectDuplicates } from "../../src/admin/registrations/duplicates.js";
import { col } from "../../src/core/events.js";
import { stats } from "../../src/core/stats.js";
import { api, auditFor, bearer, outboxFor, resetDatabase, tokenFor } from "./helpers.js";

// Runs the admin pipeline on the seed data: duplicates, eligibility, allotment,
// check-in and stats.

let s: SeedSummary;
let E: string;
let org: string;
let vol: string;

beforeAll(async () => {
  await resetDatabase();
  s = await seed();
  E = s.eventId;
  org = await tokenFor(s.staff.find((x) => x.role === "organizer")!.uid, { role: "organizer", eventId: E });
  vol = await tokenFor(s.staff.find((x) => x.role === "volunteer")!.uid, { role: "volunteer", eventId: E });
});

const pairId = (a: string, b: string) => (a < b ? `${a}_${b}` : `${b}_${a}`);

describe("seed", () => {
  it("creates the planned data set", async () => {
    const count = async (path: string) => await db.collection(path).count();
    expect(await count(`events/${E}/participants`)).toBe(200);
    expect(await count(`events/${E}/teams`)).toBe(50);
    expect(await count(`events/${E}/rooms`)).toBe(10);
    expect(await count(`events/${E}/slots`)).toBe(6);
    expect(await count(`events/${E}/submissions`)).toBe(10);
    const roles = s.staff.reduce<Record<string, number>>((m, x) => ({ ...m, [x.role]: (m[x.role] ?? 0) + 1 }), {});
    expect(roles).toEqual({ superadmin: 1, organizer: 1, mentor: 5, judge: 5, volunteer: 10 });
    const rubric = await db.doc(DOC.rubric(E)).get();
    expect(rubric.get("criteria").reduce((t: number, c: { weight: number }) => t + c.weight, 0)).toBe(100);
  });

  it("every test login shown on the sign-in pages works", async () => {
    const { password } = (await api().get("/api/auth/test-login")).body;
    const signIn = (app: string, email: string) => api().post("/api/auth/password").send({ app, email, password });
    for (const { role, email } of DEMO_LOGINS.staff) expect((await signIn("admin", email)).status, role).toBe(200);
    expect((await signIn("participant", DEMO_LOGINS.student)).status).toBe(200);
  });
});

describe("registrations and duplicates", () => {
  it("lists participants with filters and pagination", async () => {
    const p1 = await api().get(`/api/admin/events/${E}/participants?limit=25`).set(bearer(org));
    expect(p1.status).toBe(200);
    expect(p1.body.items).toHaveLength(25);
    const p2 = await api().get(`/api/admin/events/${E}/participants?limit=25&after=${p1.body.next}`).set(bearer(org));
    expect(p2.body.items[0].id > p1.body.items[24].id).toBe(true);
    const byTeam = await api().get(`/api/admin/events/${E}/participants?teamId=team01`).set(bearer(org));
    expect(byTeam.body.items.every((p: { teamId: string }) => p.teamId === "team01")).toBe(true);
  });

  it("masks contact details for volunteers but not organizers", async () => {
    const o = await api().get(`/api/admin/events/${E}/participants/p002`).set(bearer(org));
    const v = await api().get(`/api/admin/events/${E}/participants/p002`).set(bearer(vol));
    expect(o.body.profile.email).toMatch(/@students\.test$/);

    expect(v.body.profile.email).toMatch(/^\w\*\*\*@/);

    expect(v.body.profile.emailHash).toBeUndefined();
  });

  it("finds every planted duplicate", async () => {
    await detectDuplicates(E);
    const res = await api().get(`/api/admin/events/${E}/duplicates`).set(bearer(org));
    const ids = new Set(res.body.items.map((d: { id: string }) => d.id));
    for (const d of s.plantedDuplicates) expect(ids).toContain(pairId(...d.uids));
    const emailDup = res.body.items.find((d: { id: string }) => d.id === pairId(...s.plantedDuplicates[4]!.uids));
    expect(emailDup.matchType).toBe("email");
  });

  it("merge keeps the earlier record and moves team membership to it", async () => {
    // Earlier record is solo; the later duplicate sits in a team.
    const now = Date.now();
    await col(E, "participants").doc("early").set({ name: "Zed Early", college: "Comet College", registeredAt: Timestamp.fromMillis(now - 1e6), status: "registered" });
    await col(E, "participants").doc("late").set({ name: "Zed Earlyy", college: "Comet College", registeredAt: Timestamp.fromMillis(now), status: "registered", teamId: "team02" });
    await col(E, "teams").doc("team02").update({ memberUids: [...(await col(E, "teams").doc("team02").get()).get("memberUids"), "late"] });
    await detectDuplicates(E);

    const res = await api().post(`/api/admin/events/${E}/duplicates/${pairId("early", "late")}/merge`).set(bearer(org)).send({ reason: "Same person" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ kept: "early", merged: "late" });

    const team = await col(E, "teams").doc("team02").get();
    expect(team.get("memberUids")).toContain("early");
    expect(team.get("memberUids")).not.toContain("late");
    expect((await col(E, "participants").doc("early").get()).get("teamId")).toBe("team02");
    expect((await col(E, "participants").doc("late").get()).get("mergedInto")).toBe("early");
    expect(await auditFor(E, "duplicate.merge")).toHaveLength(1);

    const again = await api().post(`/api/admin/events/${E}/duplicates/${pairId("early", "late")}/merge`).set(bearer(org)).send({ reason: "Again" });
    expect(again.status).toBe(409);
  });

  it("dismisses a duplicate with a reason", async () => {
    const [a, b] = s.plantedDuplicates[0]!.uids;
    const res = await api().post(`/api/admin/events/${E}/duplicates/${pairId(a, b)}/dismiss`).set(bearer(org)).send({ reason: "Twins, checked ID" });
    expect(res.status).toBe(200);
    const noReason = await api().post(`/api/admin/events/${E}/duplicates/${pairId(...s.plantedDuplicates[1]!.uids)}/dismiss`).set(bearer(org)).send({});
    expect(noReason.status).toBe(400);
  });
});

describe("eligibility", () => {
  it("splits the seed into eligible, flagged and rejected with readable reasons", async () => {
    const res = await api().post(`/api/admin/events/${E}/eligibility/run`).set(bearer(org)).send({});
    expect(res.status).toBe(200);
    expect(res.body.eligible).toBeGreaterThan(150);
    expect(res.body.rejected).toBeGreaterThan(0);
    expect(res.body.flagged).toBeGreaterThan(0);

    for (const x of s.ineligible) {
      const p = await col(E, "participants").doc(x.uid).get();
      if (p.get("mergedInto")) continue;
      if (x.why.startsWith("year")) expect(p.get("eligibility")).toMatchObject({ result: "rejected", reason: expect.stringContaining("Year 6") });
      if (x.why.startsWith("college")) expect(p.get("eligibility")).toMatchObject({ result: "flagged", reason: expect.stringContaining("approved list") });
      if (x.why.startsWith("missing")) expect(p.get("eligibility")).toMatchObject({ result: "flagged", reason: "Missing: city" });
    }
  });

  it("queues one message per person, and a re-run queues nothing new", async () => {
    const before = (await outboxFor("p002")).length;
    expect(before).toBe(1);
    const rerun = await runEligibility(E);
    expect(rerun.changed).toBe(0);
    expect((await outboxFor("p002")).length).toBe(1);
  });

  it("an override sticks across re-runs and is audited", async () => {
    const target = s.ineligible.find((x) => x.why.startsWith("college"))!.uid;
    const res = await api().post(`/api/admin/events/${E}/participants/${target}/eligibility`).set(bearer(org)).send({ result: "eligible", reason: "Partner college, approved by organizer" });
    expect(res.status).toBe(200);
    await runEligibility(E);
    expect((await col(E, "participants").doc(target).get()).get("eligibility.result")).toBe("eligible");
    expect(await auditFor(E, "eligibility.override")).toHaveLength(1);
  });
});

describe("allotment", () => {
  it("places everyone with zero capacity violations and every team together", async () => {
    const res = await api().post(`/api/admin/events/${E}/allotment/run`).set(bearer(org));
    expect(res.status).toBe(200);
    expect(res.body.capacityViolations).toBe(0);
    expect(res.body.unassigned).toEqual([]);

    const [parts, rooms] = await Promise.all([col(E, "participants").get(), col(E, "rooms").get()]);
    const active = parts.docs.filter((p) => !p.get("mergedInto") && p.get("status") !== "rejected" && p.get("slotId"));
    expect(active.every((p) => p.get("roomId") && p.get("seat"))).toBe(true);

    const roomsByTeam = new Map<string, Set<string>>();
    for (const p of active) {
      if (!p.get("teamId")) continue;
      roomsByTeam.set(p.get("teamId"), (roomsByTeam.get(p.get("teamId")) ?? new Set()).add(p.get("roomId")));
    }
    for (const [, set] of roomsByTeam) expect(set.size).toBe(1);

    for (const r of rooms.docs) {
      const inRoom = parts.docs.filter((p) => p.get("roomId") === r.id);
      expect(inRoom.length).toBe(r.get("occupied"));
      expect(inRoom.length).toBeLessThanOrEqual(r.get("capacity"));
      expect(new Set(inRoom.map((p) => p.get("seat"))).size).toBe(inRoom.length);
    }
  });

  it("puts teams in their track's rooms when there's space", async () => {
    const [parts, rooms] = await Promise.all([col(E, "participants").get(), col(E, "rooms").get()]);
    const trackOf = new Map(rooms.docs.map((r) => [r.id, r.get("track")]));
    const placed = parts.docs.filter((p) => p.get("teamId") && p.get("roomId"));
    const inTrack = placed.filter((p) => trackOf.get(p.get("roomId")) === p.get("track"));
    expect(inTrack.length / placed.length).toBeGreaterThan(0.6);
  });

  it("moves a participant with a reason (audited), and refuses a full room", async () => {
    const rooms = await col(E, "rooms").get();
    const p = (await col(E, "participants").where("teamId", "==", "team05").get()).docs[0]!;
    const target = rooms.docs.find((r) => r.id !== p.get("roomId") && r.get("occupied") < r.get("capacity"))!;
    const res = await api().post(`/api/admin/events/${E}/participants/${p.id}/move`).set(bearer(org)).send({ roomId: target.id, reason: "Needs accessible room" });
    expect(res.status).toBe(200);
    expect((await col(E, "participants").doc(p.id).get()).get("roomId")).toBe(target.id);
    expect(await auditFor(E, "allotment.move")).toHaveLength(1);

    // Someone else, and a room that isn't theirs. It is read again, because the move
    // above may have changed how many people are in it.
    const p2 = (await col(E, "participants").where("teamId", "==", "team06").get()).docs[0]!;
    const full = await rooms.docs.find((r) => r.id !== target.id && r.id !== p2.get("roomId"))!.ref.get();
    await full.ref.update({ capacity: full.get("occupied") });
    const refused = await api().post(`/api/admin/events/${E}/participants/${p2.id}/move`).set(bearer(org)).send({ roomId: full.id, reason: "Test" });
    expect(refused.status).toBe(409);
    await full.ref.update({ capacity: full.get("capacity") });
  });
});

describe("check-in by name", () => {
  const route = () => `/api/admin/events/${E}/checkins`;
  let person: { id: string; name: string; seat: string };

  it("a volunteer finds the person by any part of the name", async () => {
    const p = (await col(E, "participants").where("slotId", "==", "slot4").get()).docs.find((d) => d.get("roomId") && !d.get("mergedInto"))!;
    person = { id: p.id, name: p.get("name"), seat: p.get("seat") };
    const found = await api().get(`/api/admin/events/${E}/participants?name=${encodeURIComponent(person.name.slice(1).toUpperCase())}`).set(bearer(vol));
    expect(found.body.items.map((x: { id: string }) => x.id)).toContain(person.id);
  });

  it("checks them in once, even when two volunteers do it together", async () => {
    const both = await Promise.all([1, 2].map(() => api().post(route()).set(bearer(vol)).send({ participantId: person.id })));
    expect(both.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(both.find((r) => r.status === 201)!.body).toMatchObject({ name: person.name, seat: person.seat });
    expect((await col(E, "participants").doc(person.id).get()).get("status")).toBe("room_assigned");
    expect((await outboxFor(person.id)).filter((m) => m.template === "checkin_welcome")).toHaveLength(1);
  });

  it("refuses merged records and unknown people", async () => {
    expect((await api().post(route()).set(bearer(vol)).send({ participantId: "late" })).status).toBe(404);
    expect((await api().post(route()).set(bearer(vol)).send({ participantId: "nobody" })).status).toBe(404);
  });

  it("an organizer can undo it with a reason, and the person can be checked in again", async () => {
    const [entry] = (await api().get(route()).set(bearer(vol))).body.items;
    expect(entry.name).toBe(person.name);
    expect((await api().post(`${route()}/${entry.id}/undo`).set(bearer(vol)).send({ reason: "Wrong person" })).status).toBe(403);
    expect((await api().post(`${route()}/${entry.id}/undo`).set(bearer(org)).send({})).status).toBe(400);
    expect((await api().post(`${route()}/${entry.id}/undo`).set(bearer(org)).send({ reason: "Wrong person" })).status).toBe(200);
    const after = await col(E, "participants").doc(person.id).get();
    expect(after.get("checkedInAt") ?? null).toBeNull();
    expect(after.get("status")).toBe("travel_booked");
    expect(await auditFor(E, "checkin.undo")).toHaveLength(1);
    expect((await api().post(route()).set(bearer(vol)).send({ participantId: person.id })).status).toBe(201);
    const undone = await api().get(`${route()}?filter=undone`).set(bearer(org));
    expect(undone.body.items).toHaveLength(1);
  });
});

describe("live stats", () => {
  it("dashboard numbers match a manual count", async () => {
    await stats.flushAll();
    await stats.recompute(E);
    const live = (await db.doc(DOC.liveStats(E)).get()).data()!;

    const parts = (await col(E, "participants").get()).docs;
    const active = parts.filter((p) => !p.get("mergedInto"));
    expect(live.registrations).toBe(active.length);
    expect(live.eligible).toBe(parts.filter((p) => p.get("eligibility.result") === "eligible").length);
    expect(live.flagged).toBe(parts.filter((p) => p.get("eligibility.result") === "flagged").length);
    expect(live.teams).toBe(50);
    expect(live.checkedIn).toBe(1);
    expect(live.checkedIn).toBe(parts.filter((p) => p.get("checkedInAt")).length);
    expect(live.submissions).toBe(10);
    for (const [slotId, v] of Object.entries(live.arrivedBySlot as Record<string, { expected: number }>)) {
      expect(v.expected).toBe(parts.filter((p) => p.get("slotId") === slotId).length);
    }
    const rooms = await col(E, "rooms").get();
    for (const r of rooms.docs) expect(live.roomOccupancy[r.id]).toEqual({ capacity: r.get("capacity"), occupied: r.get("occupied") });
    const queued = await db.collection(COL.outbox).where("eventId", "==", E).where("status", "==", "queued").count();
    expect(live.outbox.queued).toBe(queued);
  });

  it("is readable through the API by organizers only", async () => {
    expect((await api().get(`/api/admin/events/${E}/stats`).set(bearer(org))).status).toBe(200);
    expect((await api().get(`/api/admin/events/${E}/stats`).set(bearer(vol))).status).toBe(403);
  });
});

describe("rebalance after a slot ends", () => {
  it("frees no-show seats once the slot plus grace period is over", async () => {
    const slot = col(E, "slots").doc("slot1");
    await slot.update({ endAt: Timestamp.fromMillis(Date.now() - 2 * 3600_000) });
    const inSlot = (await col(E, "participants").where("slotId", "==", "slot1").get()).docs.filter((p) => p.get("roomId"));
    expect(inSlot.length).toBeGreaterThan(0);

    const out = await rebalanceDueSlots(E);
    expect(out).toMatchObject({ slots: 1, released: inSlot.length });
    const after = await col(E, "participants").where("slotId", "==", "slot1").get();
    expect(after.docs.every((p) => !p.get("roomId"))).toBe(true);
    expect((await slot.get()).get("rebalancedAt")).toBeTruthy();
    expect((await rebalanceDueSlots(E)).slots).toBe(0); // runs once per slot
  });
});

describe("rebalance seats late arrivals with their team", () => {
  it("a late arrival without a seat joins the room of a teammate who's already in", async () => {
    const slot = col(E, "slots").doc("slot2");
    const team = (await col(E, "participants").where("slotId", "==", "slot2").get()).docs.filter((p) => p.get("teamId") && p.get("roomId"));
    const teamId = team[0]!.get("teamId");
    const [onTime, late] = team.filter((p) => p.get("teamId") === teamId);
    const room = onTime!.get("roomId");

    // One member checked in on time; the other arrived late after losing their seat.
    await onTime!.ref.update({ checkedInAt: Timestamp.now() });
    await late!.ref.update({ checkedInAt: Timestamp.now(), roomId: FieldValue.delete(), seat: FieldValue.delete() });
    await col(E, "rooms").doc(room).update({ occupied: FieldValue.increment(-1) });
    await slot.update({ endAt: Timestamp.fromMillis(Date.now() - 2 * 3600_000) });

    const out = await rebalanceDueSlots(E);
    expect(out.seated).toBeGreaterThanOrEqual(1);
    const after = (await late!.ref.get()).data()!;
    expect(after.roomId).toBe(room);
    expect(after.seat).toMatch(/-\d+$/);
    expect((await onTime!.ref.get()).get("roomId")).toBe(room); // checked-in people keep their seat
  });

  it("seeded people have photos from this computer", async () => {
    const people = await db.collection(COL.users).where("eventId", "==", E).where("role", "==", "participant").get();
    expect(people.size).toBeGreaterThan(190);
    expect(people.docs.every((p) => isLocalUploadUrl(p.get("photoUrl")))).toBe(true);
    const photo = await api().get(new URL(people.docs[0]!.get("photoUrl")).pathname);
    expect(photo.status).toBe(200);
    expect(photo.headers["content-type"]).toContain("image/svg+xml");
  });
});
