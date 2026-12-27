import { COL, DOC, eventPath } from "@aura/shared";
import { FieldValue, Timestamp, db, type DocumentReference, type WriteBatch } from "../../apps/server/src/core/db.js";
import { emailFields, hashPassword } from "../../apps/server/src/core/accounts.js";
import { hashEmail, lookupHash } from "../../apps/server/src/core/crypto.js";
import { LOCAL } from "@aura/shared/local";
import { stats } from "../../apps/server/src/core/stats.js";
import { clearUploads, storeFile } from "../../apps/server/src/core/uploads.js";
import { avatarSvg, deckPdf } from "./demo-files.js";
import { seedExtras } from "./seed-extras.js";

// Realistic seed data for the local database (plan D7): 1 event, 200 participants
// (with planted duplicates and ineligible people), 50 teams, 10 rooms,
// 6 arrival slots, 5 mentors, 5 judges, 10 volunteers, a rubric and sample
// submissions with a small deck each. Pictures and decks are made here, so it
// needs no internet. Deterministic: the same seed number always produces the
// same data.

export const SEED_EVENT_CODE = LOCAL.eventCode;
export const SUPERADMIN_EMAIL = "superadmin@aura.test";

export const DEMO_STUDENT_EMAIL = "participant@aura.test";
const PASSWORD = "aura-dev-123";

/** Small deterministic PRNG (mulberry32). */
function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (lo: number, hi: number) => lo + Math.floor(next() * (hi - lo + 1)),
    pick: <T>(xs: readonly T[]) => xs[Math.floor(next() * xs.length)]!,
    sample: <T>(xs: readonly T[], n: number) => [...xs].sort(() => next() - 0.5).slice(0, n),
  };
}

const FIRST = [
  "Aarav",
  "Vivaan",
  "Aditya",
  "Vihaan",
  "Arjun",
  "Sai",
  "Reyansh",
  "Krishna",
  "Ishaan",
  "Rohan",
  "Ananya",
  "Diya",
  "Saanvi",
  "Aadhya",
  "Kavya",
  "Isha",
  "Meera",
  "Priya",
  "Riya",
  "Sneha",
  "Neha",
  "Pooja",
  "Kunal",
  "Rahul",
  "Siddharth",
  "Tanvi",
  "Nikhil",
  "Aman",
  "Divya",
  "Harsh",
  "Manav",
  "Zoya",
  "Farhan",
  "Sara",
  "Kabir",
  "Tara",
  "Yash",
  "Anika",
  "Dev",
  "Nisha",
] as const;
const LAST = [
  "Sharma",
  "Verma",
  "Patel",
  "Iyer",
  "Nair",
  "Reddy",
  "Gupta",
  "Mehta",
  "Joshi",
  "Kulkarni",
  "Desai",
  "Shah",
  "Rao",
  "Singh",
  "Khan",
  "Das",
  "Bose",
  "Chatterjee",
  "Pillai",
  "Menon",
  "Bhat",
  "Kapoor",
  "Malhotra",
  "Agarwal",
  "Jain",
] as const;
export const SEED_COLLEGES = [
  "SAKEC",
  "VJTI",
  "SPIT",
  "DJSCE",
  "KJSCE",
  "TSEC",
  "VESIT",
  "Thadomal",
] as const;
const OTHER_COLLEGES = ["Unknown Institute", "Night School of Tech"] as const;
const CITIES = ["Mumbai", "Pune", "Nashik", "Thane", "Navi Mumbai", "Nagpur"] as const;
const SKILLS = [
  "react",
  "node",
  "python",
  "ml",
  "design",
  "flutter",
  "android",
  "devops",
  "solidity",
  "data",
  "ui",
  "backend",
  "sql",
  "go",
] as const;
export const SEED_TRACKS = ["AI", "FinTech", "HealthTech", "Open"] as const;
const TEAM_WORDS = [
  "Byte",
  "Null",
  "Pixel",
  "Quantum",
  "Stack",
  "Lambda",
  "Async",
  "Kernel",
  "Vector",
  "Neon",
  "Cipher",
  "Echo",
  "Delta",
  "Orbit",
  "Flux",
] as const;
const TEAM_WORDS_2 = [
  "Busters",
  "Pointers",
  "Ninjas",
  "Wizards",
  "Hackers",
  "Coders",
  "Builders",
  "Crew",
  "Squad",
  "Labs",
] as const;

/** How many teams have already submitted. */
const SUBMISSIONS = 10;

export interface SeedSummary {
  eventId: string;
  eventCode: string;
  participants: number;
  teams: number;
  plantedDuplicates: { kind: string; uids: [string, string] }[];
  ineligible: { uid: string; why: string }[];
  staff: { role: string; email: string; uid: string; pin?: string }[];
  password: string;
  /** The judge who scores 3 points lower than everyone else (D24 outlier). */
  harshJudge: string;
}

/** Wipes the local database and the uploaded files. */
export async function resetDatabase() {
  await db.wipe();
  await clearUploads();
}

/** Adds an account and reserves its email. */
function account(w: WriteBatch, uid: string, email: string, data: Record<string, unknown>) {
  w.set(db.collection(COL.users).doc(uid), { skills: [], ...data, ...emailFields(email), createdAt: FieldValue.serverTimestamp() });
  w.set(db.doc(DOC.uniqueKey(hashEmail(email))), { uid, createdAt: FieldValue.serverTimestamp() });
}

export async function seed(opts: { seed?: number; now?: Date } = {}): Promise<SeedSummary> {
  const r = rng(opts.seed ?? 2026);
  const passwordHash = await hashPassword(PASSWORD);
  const now = opts.now ?? new Date();
  const day = 24 * 60 * 60_000;
  const at = (ms: number) => Timestamp.fromMillis(now.getTime() + ms);

  // ---------- event ----------
  const eventRef = db.collection(COL.events).doc();
  const eventId = eventRef.id;
  const startAt = now.getTime() + 7 * day;
  const w = db.batch();
  w.set(eventRef, {
    name: "AURA Demo Hackathon 2026",
    code: SEED_EVENT_CODE,
    mode: "offline",
    startAt: at(7 * day),
    endAt: at(9 * day),
    teamMin: 2,
    teamMax: 4,
    tracks: [...SEED_TRACKS],
    rounds: [
      {
        id: "r1",
        name: "Final judging",
        startAt: at(9 * day - 6 * 3600_000),
        endAt: at(9 * day - 2 * 3600_000),
      },
    ],
    eligibilityRules: {
      allowedYears: [1, 2, 3, 4, 5], // 5 = postgraduate
      allowedColleges: [...SEED_COLLEGES],
      requiredFields: ["college", "city"],
    },
    deadlines: { teamLock: at(5 * day), submission: at(9 * day - 8 * 3600_000) },
    leaderboardVisible: false,
  });
  w.set(db.doc(DOC.liveStats(eventId)), stats.initial());
  w.set(db.doc(DOC.rubric(eventId)), {
    criteria: [
      { id: "innovation", name: "Innovation", weight: 30, max: 10 },
      { id: "execution", name: "Execution", weight: 30, max: 10 },
      { id: "impact", name: "Impact", weight: 25, max: 10 },
      { id: "presentation", name: "Presentation", weight: 15, max: 10 },
    ],
  });

  // ---------- rooms (216 seats) and slots ----------
  const roomIds: string[] = [];
  const rooms = [
    ...SEED_TRACKS.flatMap((track, i) => [
      {
        name: `${String.fromCharCode(65 + i)}101`,
        floor: "1",
        capacity: 24,
        track,
        mentorDesk: true,
      },
      {
        name: `${String.fromCharCode(65 + i)}102`,
        floor: "1",
        capacity: 24,
        track,
        mentorDesk: false,
      },
    ]),
    { name: "Hall-1", floor: "G", capacity: 12, mentorDesk: false },
    { name: "Hall-2", floor: "G", capacity: 12, mentorDesk: false },
  ];
  for (const room of rooms) {
    const ref = db.collection(eventPath(eventId, "rooms")).doc();
    roomIds.push(ref.id);
    w.set(ref, { ...room, occupied: 0 });
  }
  const slotIds: string[] = [];
  const slotDocs: { ref: DocumentReference; doc: Record<string, unknown> }[] = [];
  for (let i = 0; i < 6; i++) {
    const ref = db.collection(eventPath(eventId, "slots")).doc(`slot${i + 1}`);
    slotIds.push(ref.id);
    const s = startAt - 3 * 3600_000 + i * 30 * 60_000; // every 30 minutes from 3h before start
    slotDocs.push({
      ref,
      doc: {
        startAt: Timestamp.fromMillis(s),
        endAt: Timestamp.fromMillis(s + 30 * 60_000),
        capacity: 40,
        booked: 0,
      },
    });
  }

  // ---------- staff ----------
  const staff: SeedSummary["staff"] = [];
  const add = (role: string, i: number, extra: Record<string, unknown> = {}) => {
    const email = `${role}${i}@aura.test`;
    const uid = db.collection(COL.users).doc().id;
    account(w, uid, email, { name: `${role[0]!.toUpperCase()}${role.slice(1)} ${i}`, role, eventId, passwordHash, disabled: false, ...extra });
    staff.push({ role, email, uid });
    return uid;
  };
  const superUid = db.collection(COL.users).doc().id;
  account(w, superUid, SUPERADMIN_EMAIL, { name: "Super Admin", role: "superadmin", eventId: "*", passwordHash });
  staff.push({ role: "superadmin", email: SUPERADMIN_EMAIL, uid: superUid });
  add("organizer", 1);
  const mentors = [];
  for (let i = 1; i <= 5; i++) mentors.push(add("mentor", i));
  const judges = [];
  for (let i = 1; i <= 5; i++) judges.push(add("judge", i));
  for (let i = 1; i <= 10; i++) {
    const pin = String(100000 + i); // 100001 … 100010 (dev only)
    const key = lookupHash(`pin:${eventId}:${pin}`);
    const uid = add("volunteer", i, { pinKey: key });
    w.set(db.collection(eventPath(eventId, "volunteerPins")).doc(key), {
      uid,
      createdAt: FieldValue.serverTimestamp(),
    });
    staff[staff.length - 1]!.pin = pin;
  }

  // ---------- participants ----------
  // 180 in 50 teams (30 of 4, 20 of 3) + 20 solo; some planted problems.
  const teamSizes = [...Array(30).fill(4), ...Array(20).fill(3)] as number[];
  const ineligible: SeedSummary["ineligible"] = [];
  let n = 0;
  const makePerson = (teamIdx: number | null) => {
    n++;
    const first = r.pick(FIRST);
    const last = r.pick(LAST);
    let college: string = r.pick(SEED_COLLEGES);
    let year: number | undefined = r.int(1, 4);
    let city: string | undefined = r.pick(CITIES);
    const uid = `p${String(n).padStart(3, "0")}`;
    // Planted eligibility problems.
    if (n % 41 === 0) {
      year = 6;
      ineligible.push({ uid, why: "year 6 → rejected" });
    } else if (n % 53 === 0) {
      college = r.pick(OTHER_COLLEGES);
      ineligible.push({ uid, why: "college not on list → flagged" });
    } else if (n % 67 === 0) {
      city = undefined;
      ineligible.push({ uid, why: "missing city → flagged" });
    }
    return { uid, name: `${first} ${last}`, first, last, college, year, city, teamIdx };
  };

  const all: ReturnType<typeof makePerson>[] = [];
  teamSizes.forEach((size, t) => {
    for (let k = 0; k < size; k++) all.push(makePerson(t));
  });
  for (let k = 0; k < 20; k++) all.push(makePerson(null));

  // Stable participant login for the local participant dashboard.
  const demoParticipant = all[0]!;
  // Planted duplicates: 4 fuzzy (typo'd name, same college, new email) and
  // 2 with the same email (as if imported before uniqueness checks existed).
  const plantedDuplicates: SeedSummary["plantedDuplicates"] = [];
  const solos = all.filter((p) => p.teamIdx === null);
  for (let k = 0; k < 6; k++) {
    const original = all[k * 23 + 5]!;
    const dup = solos[k]!;
    const typo = k % 2 ? original.name.replace(/a/, "aa") : original.name.replace(/(\w)$/, "$1h");
    Object.assign(dup, {
      name: typo,
      college: original.college,
      year: original.year,
      city: original.city,
    });
    plantedDuplicates.push({ kind: k < 4 ? "fuzzy" : "email", uids: [original.uid, dup.uid] });
  }
  const sameEmailAs = new Map(
    plantedDuplicates.filter((d) => d.kind === "email").map((d) => [d.uids[1], d.uids[0]]),
  );

  const emailOf = (p: (typeof all)[number]) =>
    `${p.first}.${p.last}.${p.uid}@students.test`.toLowerCase();

  const teamIds = teamSizes.map((_, t) => `team${String(t + 1).padStart(2, "0")}`);
  const teamTracks = teamSizes.map(() => r.pick(SEED_TRACKS));
  const teamSlots = teamSizes.map((_, t) => slotIds[t % slotIds.length]!);
  const registeredBase = now.getTime() - 20 * day;

  const photoUrls = new Map(
    await Promise.all(
      all.map(async (p) => [p.uid, await storeFile(eventId, "photos", `${p.uid}.svg`, avatarSvg(p.name))] as const),
    ),
  );

  all.forEach((p, i) => {
    // The first person is the demo student, who signs in with a password.
    const isDemo = p === demoParticipant;
    const email = isDemo ? DEMO_STUDENT_EMAIL : emailOf(all.find((x) => x.uid === sameEmailAs.get(p.uid)) ?? p);

    const skills = r.sample(SKILLS, r.int(2, 4));
    const teamId = p.teamIdx === null ? undefined : teamIds[p.teamIdx];
    const track = p.teamIdx === null ? r.pick(SEED_TRACKS) : teamTracks[p.teamIdx];
    const isSolo = p.teamIdx === null;
    const soloIdx = isSolo ? solos.indexOf(p) : -1;

    w.set(db.collection(COL.users).doc(p.uid), {
      name: p.name,
      ...emailFields(email),
      passwordHash: isDemo ? passwordHash : undefined,
      college: p.college,
      year: p.year,
      city: p.city,
      skills,
      githubUsername: `${p.first}${p.last}${i}`.toLowerCase(),
      photoUrl: photoUrls.get(p.uid),
      role: "participant",
      eventId,
    });
    if (!sameEmailAs.has(p.uid)) {
      w.set(db.doc(DOC.uniqueKey(hashEmail(email))), {
        uid: p.uid,
        createdAt: FieldValue.serverTimestamp(),
      });
    }

    const doc: Record<string, unknown> = {
      name: p.name,
      college: p.college,
      registeredAt: Timestamp.fromMillis(registeredBase + i * 3600_000),
      status: "registered",
      track,

      // Solos 6+ (not the planted duplicates) book slots and open themselves to replacement.
      slotId: isSolo
        ? soloIdx >= 6
          ? slotIds[soloIdx % slotIds.length]
          : undefined
        : teamSlots[p.teamIdx!],
    };
    if (teamId) doc.teamId = teamId;
    if (isSolo && soloIdx >= 6 && soloIdx < 14) {
      doc.openToReplacement = { on: true, skills, availability: "Full event" };
    }
    w.set(db.collection(eventPath(eventId, "participants")).doc(p.uid), doc);

    // Solos 14–19 are on the waitlist.
    if (isSolo && soloIdx >= 14) {
      w.set(db.collection(eventPath(eventId, "waitlist")).doc(p.uid), {
        position: soloIdx - 13,
        eligible: true,
        status: "waiting",
        registeredAt: Timestamp.fromMillis(registeredBase + i * 3600_000),
      });
    }
  });

  // ---------- teams ----------
  const teamName = (t: number) =>
    `${TEAM_WORDS[t % TEAM_WORDS.length]} ${TEAM_WORDS_2[Math.floor(t / TEAM_WORDS.length) % TEAM_WORDS_2.length]}`;
  const repoOf = (t: number) => teamName(t).toLowerCase().replace(/[^a-z0-9]+/g, "-");
  const members = (t: number) => all.filter((p) => p.teamIdx === t).map((p) => p.uid);
  teamSizes.forEach((_, t) => {
    w.set(db.collection(eventPath(eventId, "teams")).doc(teamIds[t]!), {
      name: teamName(t),
      inviteCode: `T${String(t + 1).padStart(2, "0")}${r.int(1000, 9999)}`,
      leaderUid: members(t)[0],
      memberUids: members(t),
      createdAt: Timestamp.fromMillis(registeredBase + t * 3600_000),
      track: teamTracks[t],
      status: "forming",
      repo: t < SUBMISSIONS ? repoOf(t) : undefined,
    });
  });

  // Slot booking counts.
  const booked = new Map<string, number>();
  all.forEach((p) => {
    const slot = p.teamIdx === null ? undefined : teamSlots[p.teamIdx];
    if (slot) booked.set(slot, (booked.get(slot) ?? 0) + 1);
  });
  solos.forEach((p, k) => {
    if (k >= 6)
      booked.set(slotIds[k % slotIds.length]!, (booked.get(slotIds[k % slotIds.length]!) ?? 0) + 1);
    void p;
  });
  for (const { ref, doc } of slotDocs) w.set(ref, { ...doc, booked: booked.get(ref.id) ?? 0 });

  for (let t = 0; t < SUBMISSIONS; t++) {
    const teamId = teamIds[t]!;
    const deck = deckPdf(teamName(t), [`Track: ${teamTracks[t]}`, "Problem, solution and demo", "Sample deck made by the seed script"]);
    const sub = {
      repo: repoOf(t),
      pptUrl: await storeFile(eventId, "submissions", `${teamId}.pdf`, deck),
      submittedAt: at(-(t + 1) * 3600_000),
      submittedBy: members(t)[0],
      version: 1,
      receiptId: `RCPT-${teamId.toUpperCase()}-1`,
    };
    w.set(db.collection(eventPath(eventId, "submissions")).doc(teamId), sub);
    w.set(
      db.collection(eventPath(eventId, "submissions")).doc(teamId).collection("versions").doc("1"),
      sub,
    );
  }

  await w.commit();
  const { harshJudge } = await seedExtras({
    eventId,
    startAt,
    tracks: SEED_TRACKS,
    teamIds,
    teamTracks,
    mentors,
    judges,
    volunteers: staff.filter((x) => x.role === "volunteer").map((x) => x.uid),
    participants: all.map((p) => p.uid),
    rnd: r.next,
  });
  await stats.recompute(eventId);

  return {
    eventId,
    eventCode: SEED_EVENT_CODE,
    participants: all.length,
    teams: teamSizes.length,
    plantedDuplicates,
    ineligible,
    staff,
    password: PASSWORD,
    harshJudge,
  };
}
