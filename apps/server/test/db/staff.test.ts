import { beforeAll, describe, expect, it } from "vitest";
import { findAccount, startSession } from "../../src/core/accounts.js";
import { api, auditFor, bearer, eventBody, resetDatabase, tokenFor } from "./helpers.js";

// D5: staff and roles.

let superToken: string;
let orgToken: string;
let eventId: string;
const password = "first-password";

beforeAll(async () => {
  await resetDatabase();
  superToken = await tokenFor("super1", { role: "superadmin", eventId: "*" });
  eventId = (await api().post("/api/admin/events").set(bearer(superToken)).send(eventBody())).body.id;
});

/** What the server says about an account that signs in. */
const signedIn = async (token: string) => (await api().get("/api/auth/me").set(bearer(token))).body as Record<string, unknown>;
const signIn = (email: string, pw: string) => api().post("/api/auth/password").send({ app: "admin", email, password: pw });
const uidOf = async (email: string) => (await findAccount(email))!.id;

describe("D5: staff and roles", () => {
  it("super admin creates an organizer, who gets the role", async () => {
    const res = await api()
      .post("/api/admin/staff")
      .set(bearer(superToken))
      .send({ email: "org@aura.test", name: "Org", password, role: "organizer", eventId });
    expect(res.status).toBe(201);
    orgToken = await startSession(res.body.uid);
    expect(await signedIn(orgToken)).toMatchObject({ role: "organizer", eventId, email: "org@aura.test" });
  });

  it("organizer creates volunteer, mentor and judge in their own event", async () => {
    for (const role of ["volunteer", "mentor", "judge"]) {
      const res = await api()
        .post("/api/admin/staff")
        .set(bearer(orgToken))
        .send({ email: `${role}@aura.test`, name: role, password, role });
      expect(res.status).toBe(201);
      const login = await signIn(`${role}@aura.test`, password);
      expect(await signedIn(login.body.token)).toMatchObject({ role, eventId });
    }
    expect(await auditFor(eventId, "staff.create")).toHaveLength(4);
  });

  it("new staff need a password of at least 8 characters", async () => {
    for (const bad of [undefined, "short"]) {
      const res = await api().post("/api/admin/staff").set(bearer(orgToken)).send({ email: "z@aura.test", name: "Z", role: "judge", password: bad });
      expect(res.status).toBe(400);
    }
  });

  it("organizer cannot create an organizer or staff for another event", async () => {
    const a = await api().post("/api/admin/staff").set(bearer(orgToken)).send({ email: "x@aura.test", name: "X", password, role: "organizer" });
    expect(a.status).toBe(403);
    const b = await api()
      .post("/api/admin/staff")
      .set(bearer(orgToken))
      .send({ email: "y@aura.test", name: "Y", password, role: "judge", eventId: "other" });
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

  it("an organizer sets a new password, which signs the volunteer out and replaces the old one", async () => {
    const vol = await uidOf("volunteer@aura.test");
    const before = await startSession(vol);
    const res = await api().put(`/api/admin/staff/${vol}/password`).set(bearer(orgToken)).send({ password: "second-password" });
    expect(res.status).toBe(200);
    expect((await api().get("/api/auth/me").set(bearer(before))).status).toBe(401);
    expect((await signIn("volunteer@aura.test", password)).status).toBe(401);
    expect((await signIn("volunteer@aura.test", "second-password")).status).toBe(200);
    expect(JSON.stringify(await auditFor(eventId, "staff.password"))).not.toContain("second-password");
  });

  it("only the super admin sets an organizer's password", async () => {
    const org = await uidOf("org@aura.test");
    const set = (token: string) => api().put(`/api/admin/staff/${org}/password`).set(bearer(token)).send({ password: "second-password" });
    expect((await set(orgToken)).status).toBe(403);
    expect((await set(superToken)).status).toBe(200);
    orgToken = (await signIn("org@aura.test", "second-password")).body.token;
  });

  it("a disabled volunteer can't log in", async () => {
    const vol = await uidOf("volunteer@aura.test");
    const before = await startSession(vol);
    const dis = await api().post(`/api/admin/staff/${vol}/disable`).set(bearer(orgToken)).send({ reason: "Left the event" });
    expect(dis.status).toBe(200);
    expect((await signIn("volunteer@aura.test", "second-password")).body.error).toBe("DISABLED");
    expect((await api().get("/api/auth/me").set(bearer(before))).status).toBe(401); // signed out everywhere
  });
});
