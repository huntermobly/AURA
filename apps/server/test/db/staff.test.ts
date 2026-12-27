import { beforeAll, describe, expect, it } from "vitest";
import { findAccount, startSession } from "../../src/core/accounts.js";
import { api, auditFor, bearer, eventBody, resetDatabase, tokenFor } from "./helpers.js";

// D5: staff and roles.

let superToken: string;
let orgToken: string;
let eventId: string;
let eventCode: string;

beforeAll(async () => {
  await resetDatabase();
  superToken = await tokenFor("super1", { role: "superadmin", eventId: "*" });
  const body = eventBody();
  eventCode = body.code;
  eventId = (await api().post("/api/admin/events").set(bearer(superToken)).send(body)).body.id;
});

/** What the server says about an account that signs in. */
const signedIn = async (token: string) => (await api().get("/api/auth/me").set(bearer(token))).body as Record<string, unknown>;
const uidOf = async (email: string) => (await findAccount(email))!.id;

describe("D5: staff and roles", () => {
  it("super admin creates an organizer, who gets the role", async () => {
    const res = await api()
      .post("/api/admin/staff")
      .set(bearer(superToken))
      .send({ email: "org@aura.test", name: "Org", role: "organizer", eventId });
    expect(res.status).toBe(201);
    orgToken = await startSession(res.body.uid);
    expect(await signedIn(orgToken)).toMatchObject({ role: "organizer", eventId, email: "org@aura.test" });
  });

  it("organizer creates volunteer, mentor and judge in their own event", async () => {
    for (const role of ["volunteer", "mentor", "judge"]) {
      const res = await api()
        .post("/api/admin/staff")
        .set(bearer(orgToken))
        .send({ email: `${role}@aura.test`, name: role, role });
      expect(res.status).toBe(201);
      expect(await signedIn(await startSession(res.body.uid))).toMatchObject({ role, eventId });
    }
    expect(await auditFor(eventId, "staff.create")).toHaveLength(4);
  });

  it("organizer cannot create an organizer or staff for another event", async () => {
    const a = await api().post("/api/admin/staff").set(bearer(orgToken)).send({ email: "x@aura.test", name: "X", role: "organizer" });
    expect(a.status).toBe(403);
    const b = await api()
      .post("/api/admin/staff")
      .set(bearer(orgToken))
      .send({ email: "y@aura.test", name: "Y", role: "judge", eventId: "other" });
    expect(b.status).toBe(403);
  });

  it("lists staff with decrypted emails for the organizer", async () => {
    const res = await api().get("/api/admin/staff").set(bearer(orgToken));
    expect(res.status).toBe(200);
    expect(res.body.items.map((s: { email: string }) => s.email).sort()).toEqual(
      ["judge@aura.test", "mentor@aura.test", "org@aura.test", "volunteer@aura.test"],
    );
  });

  it("changes a role (audited), which applies at once", async () => {
    const mentor = await uidOf("mentor@aura.test");
    const res = await api().patch(`/api/admin/staff/${mentor}/role`).set(bearer(orgToken)).send({ role: "judge", reason: "Needed more judges" });
    expect(res.status).toBe(200);
    expect(await signedIn(await startSession(mentor))).toMatchObject({ role: "judge" });
    const [entry] = await auditFor(eventId, "staff.role");
    expect(entry).toMatchObject({ before: { role: "mentor" }, after: { role: "judge" }, reason: "Needed more judges" });
  });

  it("issues a volunteer PIN that signs the volunteer in", async () => {
    const vol = await uidOf("volunteer@aura.test");
    const pinRes = await api().post(`/api/admin/staff/${vol}/pin`).set(bearer(orgToken));
    expect(pinRes.status).toBe(200);
    expect(pinRes.body.pin).toMatch(/^\d{6}$/);

    const login = await api().post("/api/admin/auth/volunteer-login").send({ eventCode, pin: pinRes.body.pin });
    expect(login.status).toBe(200);
    expect(await signedIn(login.body.token)).toMatchObject({ uid: vol, role: "volunteer", eventId });

    const wrongPin = pinRes.body.pin === "000000" ? "111111" : "000000";
    const wrong = await api().post("/api/admin/auth/volunteer-login").send({ eventCode, pin: wrongPin });
    expect(wrong.status).toBe(401);

    // A new PIN replaces the old one (they differ unless the 1-in-a-million repeat happens).
    const again = await api().post(`/api/admin/staff/${vol}/pin`).set(bearer(orgToken));
    if (again.body.pin !== pinRes.body.pin) {
      const old = await api().post("/api/admin/auth/volunteer-login").send({ eventCode, pin: pinRes.body.pin });
      expect(old.status).toBe(401);
    }
  });

  it("a disabled volunteer can't log in", async () => {
    const vol = await uidOf("volunteer@aura.test");
    const { pin } = (await api().post(`/api/admin/staff/${vol}/pin`).set(bearer(orgToken))).body;
    const before = await startSession(vol);
    const dis = await api().post(`/api/admin/staff/${vol}/disable`).set(bearer(orgToken)).send({ reason: "Left the event" });
    expect(dis.status).toBe(200);
    const login = await api().post("/api/admin/auth/volunteer-login").send({ eventCode, pin });
    expect(login.status).toBe(401);
    expect((await findAccount("volunteer@aura.test"))!.get("disabled")).toBe(true);
    expect((await api().get("/api/auth/me").set(bearer(before))).status).toBe(401); // signed out everywhere
  });
});
