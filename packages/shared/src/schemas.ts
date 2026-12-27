import { z } from "zod";
import {
  AudienceType,
  CertificateType,
  Channel,

  ComplaintStatus,
  ConnectionStatus,
  DuplicateMatchType,
  DuplicateStatus,
  EligibilityResult,

  EventMode,
  MentorSlotStatus,
  OutboxStatus,
  ParticipantStatus,
  Priority,
  ReplacementStatus,
  RequestStatus,
  RewardStatus,
  Role,
  TaskStatus,
  TeamChangeType,
  TeamStatus,
  TicketStatus,
  WaitlistStatus,
} from "./enums.js";

// The shape of each database row (plan 4.2). IDs are not part of the shape.

/** The part of the server's Timestamp class these shapes rely on. */
export interface TimestampLike {
  seconds: number;
  nanoseconds: number;
  toDate(): Date;
  toMillis(): number;
}
export const TimestampValue = z.custom<TimestampLike>(
  (v) => typeof v === "object" && v !== null && typeof (v as TimestampLike).toMillis === "function",
  { message: "Expected a timestamp" },
);

const id = z.string().min(1);
const url = z.url();

// ---------- top level ----------

export const User = z.object({
  name: z.string(),
  emailHash: z.string().optional(),
  emailEnc: z.string().optional(),
  /** Only accounts that sign in with a password. */
  passwordHash: z.string().optional(),
  college: z.string().optional(),
  year: z.number().int().optional(),
  city: z.string().optional(),
  skills: z.array(z.string()).default([]),
  githubUsername: z.string().optional(),
  role: Role,
  photoUrl: url.optional(),
  /** Staff and participants belong to one event; the super admin has "*". */
  eventId: z.string().optional(),
  disabled: z.boolean().optional(),
  /** Doc ID of the volunteer's current PIN in events/{id}/volunteerPins. */
  pinKey: z.string().optional(),
  /** Mentors: the tracks they cover (plan D20). */
  mentorTracks: z.array(z.string()).optional(),
});
export type User = z.infer<typeof User>;

/** The ID is `email_${hash}`, so a second account with the same email can't be created. */
export const UniqueKey = z.object({ uid: id, createdAt: TimestampValue });
export type UniqueKey = z.infer<typeof UniqueKey>;

/** Outbox message (plan 4.4). Doc ID is deterministic: `${reason}_${refId}_${uid}`. */
export const OutboxMessage = z.object({
  /** Event the message belongs to (dashboard filters and per-event counts). */
  eventId: id.optional(),
  channel: Channel,
  to: z.object({ uid: id }),
  template: z.string(),
  vars: z.record(z.string(), z.string()),
  priority: Priority,
  status: OutboxStatus,
  attempts: z.number().int(),
  lastError: z.string().optional(),
  lockedBy: z.string().optional(),
  lockedAt: TimestampValue.optional(),
  createdAt: TimestampValue,
  sentAt: TimestampValue.optional(),
  /** The finished text, filled in when it is delivered. */
  text: z.string().optional(),
});
export type OutboxMessage = z.infer<typeof OutboxMessage>;

export const Certificate = z.object({
  uid: id,
  eventId: id,
  type: CertificateType,
  issuedAt: TimestampValue,
  /** Printed on the PDF; copied so verification needs no other reads. */
  name: z.string(),
  eventName: z.string(),
  /** Winner certificates: final rank and team name. */
  rank: z.number().int().optional(),
  teamName: z.string().optional(),
  revoked: z.boolean().optional(),
});
export type Certificate = z.infer<typeof Certificate>;

/** Message template; body uses {{var}} placeholders. */
export const Template = z.object({ channel: Channel, body: z.string() });
export type Template = z.infer<typeof Template>;

// ---------- events/{eventId} ----------

export const EligibilityRules = z.object({
  allowedYears: z.array(z.number().int()).optional(),
  allowedColleges: z.array(z.string()).optional(),
  requiredFields: z.array(z.string()).default([]),
});
export type EligibilityRules = z.infer<typeof EligibilityRules>;

export const Round = z.object({ id, name: z.string(), startAt: TimestampValue, endAt: TimestampValue });

export const Event = z.object({
  name: z.string(),
  /** Short code volunteers type with their PIN to sign in. */
  code: z.string(),
  mode: EventMode,
  startAt: TimestampValue,
  endAt: TimestampValue,
  teamMin: z.number().int().min(1),
  teamMax: z.number().int().min(1),
  tracks: z.array(z.string()),
  rounds: z.array(Round),
  eligibilityRules: EligibilityRules,
  deadlines: z.object({ teamLock: TimestampValue, submission: TimestampValue }),
  leaderboardVisible: z.boolean(),
  /** Set when the team-lock job has run. */
  teamsLockedAt: TimestampValue.optional(),
  /** Submissions are refused once this is true (or after deadlines.submission). */
  submissionsLocked: z.boolean().optional(),
  resultsPublishedAt: TimestampValue.optional(),
  /** Meals for the food counter (plan D21). */
  meals: z
    .array(z.object({ id, name: z.string(), startAt: TimestampValue, endAt: TimestampValue }))
    .optional(),
  counters: z.array(z.string()).optional(),
  /** Participant-facing copy, map, prizes and alumni (EventContent in api.ts). */
  content: z.record(z.string(), z.unknown()).optional(),
});
export type Event = z.infer<typeof Event>;

export const Participant = z.object({
  // Copied from users/{uid} so the admin list can filter and show them without extra reads.
  name: z.string(),
  college: z.string().optional(),
  registeredAt: TimestampValue,
  status: ParticipantStatus,
  eligibility: z
    .object({
      result: EligibilityResult,
      reason: z.string(),
      /** True after a manual override; re-running the rules leaves it alone. */
      override: z.boolean().optional(),
    })
    .optional(),
  teamId: id.optional(),
  track: z.string().optional(),
  slotId: id.optional(),
  roomId: id.optional(),
  seat: z.string().optional(),
  checkedInAt: TimestampValue.optional(),
  /** ID of the official check-in (events/{id}/checkins/{checkinId}). */
  checkinId: z.string().optional(),

  openToReplacement: z
    .object({ on: z.boolean(), skills: z.array(z.string()), availability: z.string() })
    .optional(),

  /** Set when this record was merged into another as a duplicate. */
  mergedInto: id.optional(),
  /** Set when the participant withdrew from their team (plan D11). */
  withdrawnAt: TimestampValue.optional(),
});
export type Participant = z.infer<typeof Participant>;

export const Team = z.object({
  name: z.string(),
  inviteCode: z.string(),
  /** Not set while the team has no members. */
  leaderUid: id.optional(),
  memberUids: z.array(id),
  track: z.string().optional(),
  status: TeamStatus,
  /** Name or folder of the team's code, shown as text. */
  repo: z.string().optional(),
});
export type Team = z.infer<typeof Team>;

export const TeamChangeRequest = z.object({
  type: TeamChangeType,
  uid: id,
  teamId: id,
  status: RequestStatus,
  reason: z.string().optional(),
});
export type TeamChangeRequest = z.infer<typeof TeamChangeRequest>;

export const Duplicate = z.object({
  uidA: id,
  uidB: id,
  matchType: DuplicateMatchType,
  score: z.number(),
  status: DuplicateStatus,
});
export type Duplicate = z.infer<typeof Duplicate>;

export const WaitlistEntry = z.object({
  position: z.number().int(),
  eligible: z.boolean(),
  offeredAt: TimestampValue.optional(),
  status: WaitlistStatus,
  registeredAt: TimestampValue,
  offerExpiresAt: TimestampValue.optional(),
  /** Set when the replacement chain made the offer; that chain also expires it. */
  replacementId: id.optional(),
});
export type WaitlistEntry = z.infer<typeof WaitlistEntry>;

export const Replacement = z.object({
  teamId: id,
  vacantUid: id,
  candidates: z.array(id),
  currentCandidate: id.optional(),
  inviteExpiresAt: TimestampValue.optional(),
  /** Candidates who declined or let the invitation expire. */
  passed: z.array(id).default([]),
  /** Set when the candidate accepts; the admin approves after. */
  acceptedUid: id.optional(),
  status: ReplacementStatus,
  createdAt: TimestampValue,
});
export type Replacement = z.infer<typeof Replacement>;

export const Slot = z.object({
  startAt: TimestampValue,
  endAt: TimestampValue,
  capacity: z.number().int().min(0),
  booked: z.number().int().min(0),
  /** Set when the post-slot rebalance has run. */
  rebalancedAt: TimestampValue.optional(),
});
export type Slot = z.infer<typeof Slot>;

export const Room = z.object({
  name: z.string(),
  floor: z.string(),
  capacity: z.number().int().min(0),
  track: z.string().optional(),
  occupied: z.number().int().min(0),
  mentorDesk: z.boolean(),
});
export type Room = z.infer<typeof Room>;

/** Someone marked as arrived by a volunteer or organizer. */
export const Checkin = z.object({
  participantId: id,
  volunteerUid: id,
  ts: TimestampValue,
  note: z.string().optional(),
  undoneAt: TimestampValue.optional(),
  undoneBy: id.optional(),
  undoReason: z.string().optional(),
});
export type Checkin = z.infer<typeof Checkin>;

/** events/{id}/stats/live. Server-written only. */
export const LiveStats = z.object({
  registrations: z.number().int(),
  eligible: z.number().int(),
  flagged: z.number().int(),
  teams: z.number().int(),

  checkedIn: z.number().int(),
  arrivedBySlot: z.record(z.string(), z.object({ expected: z.number(), arrived: z.number() })),
  roomOccupancy: z.record(z.string(), z.object({ capacity: z.number(), occupied: z.number() })),
  submissions: z.number().int(),
  outbox: z.object({ queued: z.number(), sent: z.number(), failed: z.number() }),
  openTickets: z.number().int(),
  updatedAt: TimestampValue,
});
export type LiveStats = z.infer<typeof LiveStats>;

export const Audience = z.object({ type: AudienceType, ids: z.array(z.string()).default([]) });
export type Audience = z.infer<typeof Audience>;

export const ScheduleItem = z.object({
  title: z.string(),
  startAt: TimestampValue,
  endAt: TimestampValue,
  location: z.string().optional(),
  audience: Audience,
  updatedAt: TimestampValue.optional(),
});
export type ScheduleItem = z.infer<typeof ScheduleItem>;

export const Problem = z.object({
  track: z.string(),
  title: z.string(),
  body: z.string(),
  releaseAt: TimestampValue,
  released: z.boolean(),
});
export type Problem = z.infer<typeof Problem>;

export const Announcement = z.object({
  title: z.string(),
  body: z.string(),
  audience: Audience,
  emergency: z.boolean(),
  createdBy: id,
  sentAt: TimestampValue.optional(),
  seenCount: z.number().int(),
  /** How many people the announcement was queued for. */
  recipients: z.number().int().optional(),
});
export type Announcement = z.infer<typeof Announcement>;

export const AnnouncementSeen = z.object({ seenAt: TimestampValue });

export const MentorSlot = z.object({
  mentorUid: id,
  startAt: TimestampValue,
  endAt: TimestampValue,
  track: z.string().optional(),
  teamId: id.optional(),
  status: MentorSlotStatus,
  notes: z.string().optional(),
});
export type MentorSlot = z.infer<typeof MentorSlot>;

export const ProgressUpdate = z.object({ teamId: id, text: z.string(), createdAt: TimestampValue });
export type ProgressUpdate = z.infer<typeof ProgressUpdate>;

export const Ticket = z.object({
  createdBy: id,
  roomId: id.optional(),
  text: z.string(),
  assignedTo: id.optional(),
  status: TicketStatus,
  createdAt: TimestampValue,
  resolvedAt: TimestampValue.optional(),
  resolution: z.string().optional(),
});
export type Ticket = z.infer<typeof Ticket>;

export const Task = z.object({
  title: z.string(),
  assignedTo: id.optional(),
  shift: z.string().optional(),
  dueAt: TimestampValue.optional(),
  status: TaskStatus,
  notes: z.string().optional(),
  /** Set when the reminder was queued, so it's sent once. */
  remindedAt: TimestampValue.optional(),
});
export type Task = z.infer<typeof Task>;

/** Doc ID is `${uid}_${mealId}`, so a second claim of the same meal fails to create. */
export const FoodClaim = z.object({
  uid: id,
  mealId: id,
  claimedAt: TimestampValue,
  counter: z.string(),
  volunteerUid: id,
});
export type FoodClaim = z.infer<typeof FoodClaim>;

export const TravelPlan = z.object({
  city: z.string(),
  route: z.string(),
  mode: z.string(),
  departAt: TimestampValue,
  arriveAt: TimestampValue,
});
export type TravelPlan = z.infer<typeof TravelPlan>;

export const Circle = z.object({
  members: z.array(id),
  route: z.string(),
  meetupPoint: z.string().optional(),
  carpool: z.boolean().default(false),
});
export type Circle = z.infer<typeof Circle>;

export const CircleMessage = z.object({ uid: id, text: z.string(), sentAt: TimestampValue });

export const RubricCriterion = z.object({
  id,
  name: z.string(),
  weight: z.number().min(0).max(100),
  max: z.number().positive(),
});
export const Rubric = z
  .object({ criteria: z.array(RubricCriterion).min(1) })
  .refine((r) => r.criteria.reduce((sum, c) => sum + c.weight, 0) === 100, {
    message: "Criteria weights must total 100",
  });
export type Rubric = z.infer<typeof Rubric>;

export const JudgeAssignment = z.object({ teamIds: z.array(id) });
export type JudgeAssignment = z.infer<typeof JudgeAssignment>;

/** submissions/{teamId} holds the latest version; submissions/{teamId}/versions/{n} holds each one. */
export const Submission = z.object({
  /** Deck and demo video: files on the local server. */
  pptUrl: url.optional(),
  videoUrl: url.optional(),
  repo: z.string().optional(),
  submittedAt: TimestampValue, // server time
  version: z.number().int().min(1),
  receiptId: z.string(),
  description: z.string().optional(),
});
export type Submission = z.infer<typeof Submission>;

/** The ID is `${judgeUid}_${teamId}`, with the round added for extra rounds (DOC.score). */
export const Score = z.object({
  judgeUid: id,
  teamId: id,
  round: z.string(),
  criteria: z.record(z.string(), z.number()),
  total: z.number(),
  comment: z.string().optional(),
  locked: z.boolean(),
  lockedAt: TimestampValue.optional(),
});
export type Score = z.infer<typeof Score>;

/** events/{id}/leaderboard/current. Server-written only. */
export const Leaderboard = z.object({
  teams: z.array(
    z.object({
      teamId: id,
      teamName: z.string(),
      rank: z.number().int(),
      total: z.number(),
      breakdown: z.record(z.string(), z.number()),
      judges: z.number().int(),
    }),
  ),
  /** Judges whose average is far from the panel's (|z| ≥ 1.5). */
  outlierJudges: z.array(z.object({ judgeUid: id, average: z.number(), z: z.number() })).default([]),
  computedAt: TimestampValue,
});
export type Leaderboard = z.infer<typeof Leaderboard>;

export const Reward = z.object({
  prize: z.string(),
  amount: z.number().optional(),
  type: z.string(),
  sponsor: z.string().optional(),
  winnerTeamId: id.optional(),
  dueAt: TimestampValue,
  status: RewardStatus,
  proofUrl: url.optional(),
  confirmedAt: TimestampValue.optional(),
  /** Set by the overdue job when dueAt passes before delivery. */
  overdue: z.boolean().optional(),
  history: z.array(z.object({ at: TimestampValue, by: id, status: RewardStatus, note: z.string().optional() })).default([]),
});
export type Reward = z.infer<typeof Reward>;

export const Complaint = z.object({
  rewardId: id.optional(),
  uid: id,
  text: z.string(),
  evidenceUrls: z.array(url).default([]),
  status: ComplaintStatus,
  deadline: TimestampValue,
  history: z.array(z.object({ at: TimestampValue, by: id, note: z.string() })).default([]),
  createdAt: TimestampValue,
  escalatedAt: TimestampValue.optional(),
});
export type Complaint = z.infer<typeof Complaint>;

const ratingScore = z.number().int().min(1).max(5);
export const Rating = z.object({
  scores: z.object({
    organization: ratingScore,
    mentors: ratingScore,
    judging: ratingScore,
    comms: ratingScore,
    infra: ratingScore,
    rewards: ratingScore,
  }),
  text: z.string().optional(),
  response: z.string().optional(),
  respondedBy: id.optional(),
});
export type Rating = z.infer<typeof Rating>;

export const Connection = z.object({ fromUid: id, toUid: id, status: ConnectionStatus });
export type Connection = z.infer<typeof Connection>;

/** Create-only. Every admin mutation writes one (plan D3). */
export const AuditEntry = z.object({
  actor: id,
  action: z.string(),
  target: z.string(),
  before: z.unknown().optional(),
  after: z.unknown().optional(),
  reason: z.string().optional(),
  ts: TimestampValue,
});
export type AuditEntry = z.infer<typeof AuditEntry>;

/** Trims skills and drops repeats: "ml" and "ML" are the same skill. The first spelling stays. */
export function uniqueSkills(skills: string[]): string[] {
  const seen = new Map<string, string>();
  for (const s of skills.map((x) => x.trim()).filter(Boolean)) if (!seen.has(s.toLowerCase())) seen.set(s.toLowerCase(), s);
  return [...seen.values()];
}
export const SkillList = z.array(z.string().trim().min(1).max(40)).max(30).transform(uniqueSkills);
