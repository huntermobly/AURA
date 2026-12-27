import { beforeAll, describe, expect, it } from "vitest";
import { COL } from "@aura/shared";
import { db } from "../../src/core/db.js";
import { allotOne } from "../../src/admin/allotment/allotment.service.js";
import { decrypt, hashEmail } from "../../src/core/crypto.js";
import { col } from "../../src/core/events.js";
import { api, bearer, eventBody, resetDatabase, tokenFor } from "./helpers.js";

// CSV import (one account per email) and seating people who book late.

let E: string;
let org: string;

beforeAll(async () => {
  await resetDatabase();
  const su = await tokenFor("super1", { role: "superadmin", eventId: "*" });
  E = (await api().post("/api/admin/events").set(bearer(su)).send(eventBody())).body.id;
  org = await tokenFor("org1", { role: "organizer", eventId: E });
});

const CSV = `name,email,college,year,city,skills,githubUsername,track,teamName
Asha Rao,asha@x.test,Comet College,2,Mumbai,react;node,asharao,AI,Ctrl Alt Elite
Bilal Khan,bilal@x.test,Comet College,3,Mumbai,python|ml,bilalk,AI,Ctrl Alt Elite
Chitra Iyer,chitra@x.test,Nebula Institute,2,Pune,design,,Open,
Bad Row,not-an-email,,,,,,,
Dee Unknown,dee@x.test,Nebula Institute,2,Pune,,,Robotics,
`;

describe("CSV import", () => {
  it("imports valid rows, reports bad ones with line numbers, and forms teams", async () => {
    const res = await api().post(`/api/admin/events/${E}/registrations/import`).set(bearer(org)).send({ csv: CSV });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(3);
    expect(res.body.teamsCreated).toBe(1);
    expect(res.body.errors).toEqual([
      { row: 5, message: expect.stringMatching(/email/) },
      { row: 6, message: 'Unknown track "Robotics"' },
    ]);

    const teams = await col(E, "teams").get();
    expect(teams.docs[0]!.get("name")).toBe("Ctrl Alt Elite");
    expect(teams.docs[0]!.get("memberUids")).toHaveLength(2);
  });

  it("stores contact details encrypted, with lookup hashes", async () => {
    const users = await db.collection(COL.users).where("emailHash", "==", hashEmail("asha@x.test")).get();
    expect(users.size).toBe(1);
    const u = users.docs[0]!;
    expect(u.get("emailEnc")).not.toContain("asha");
    expect(decrypt(u.get("emailEnc"))).toBe("asha@x.test");
    expect(u.get("skills")).toEqual(["react", "node"]);
  });

  it("blocks a second registration with the same email", async () => {
    const again = `name,email,college
Bilal Again,BILAL@x.test,Comet College
`;
    const res = await api().post(`/api/admin/events/${E}/registrations/import`).set(bearer(org)).send({ csv: again });
    expect(res.body.created).toBe(0);
    expect(res.body.errors.map((e: { message: string }) => e.message)).toEqual(["This email is already registered"]);
  });
});

describe("late booking (incremental allotment)", () => {
  it("seats a late booker next to their team, or in the best free room", async () => {
    const roomA = col(E, "rooms").doc("roomA");
    const roomB = col(E, "rooms").doc("roomB");
    await roomA.set({ name: "A1", floor: "1", capacity: 2, track: "AI", mentorDesk: true, occupied: 1 });
    await roomB.set({ name: "B1", floor: "1", capacity: 10, track: "Open", mentorDesk: false, occupied: 0 });

    const team = (await col(E, "teams").get()).docs[0]!;
    const [first, second] = team.get("memberUids") as string[];
    await col(E, "participants").doc(first!).update({ roomId: "roomA", seat: "A1-1" });

    expect(await allotOne(E, second!)).toEqual({ roomId: "roomA", seat: "A1-2" });
    expect((await roomA.get()).get("occupied")).toBe(2);

    const solo = (await col(E, "participants").where("track", "==", "Open").get()).docs[0]!;
    expect(await allotOne(E, solo.id)).toEqual({ roomId: "roomB", seat: "B1-1" });
    // Calling again doesn't move them.
    expect(await allotOne(E, solo.id)).toEqual({ roomId: "roomB", seat: "B1-1" });
  });
});
