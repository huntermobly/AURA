-- AURA's local SQL database (SQLite, one file: apps/server/data/aura.db).
-- The server runs this file when it starts, so every statement must be safe to
-- repeat. core/db.ts reads the declared column types: TIMESTAMP is stored as
-- milliseconds, BOOLEAN as 0/1 and JSON as text.
--
-- Everything that belongs to an event has (event_id, id) as its key and is
-- deleted together with the event.

CREATE TABLE IF NOT EXISTS events (
  id TEXT PRIMARY KEY, name TEXT, code TEXT, mode TEXT, startAt TIMESTAMP, endAt TIMESTAMP,
  teamMin INTEGER, teamMax INTEGER, tracks JSON, rounds JSON, eligibilityRules JSON, deadlines JSON,
  leaderboardVisible BOOLEAN, teamsLockedAt TIMESTAMP, submissionsLocked BOOLEAN,
  resultsPublishedAt TIMESTAMP, meals JSON, counters JSON, content JSON
);
CREATE INDEX IF NOT EXISTS events_code ON events (code);

-- ---------- people and sign-in ----------

-- Staff and participants. Emails are encrypted (emailEnc) with a keyed hash for lookups.
CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY, name TEXT, role TEXT, eventId TEXT, emailHash TEXT, emailEnc TEXT,
  passwordHash TEXT, disabled BOOLEAN, college TEXT, year INTEGER, city TEXT, skills JSON,
  githubUsername TEXT, photoUrl TEXT, pinKey TEXT, mentorTracks JSON, notifications JSON,
  communityOptIn BOOLEAN, createdAt TIMESTAMP
);
CREATE INDEX IF NOT EXISTS users_event_role ON users (eventId, role);

-- `email_<hash>` -> the one account that uses the address.
CREATE TABLE IF NOT EXISTS uniqueKeys (id TEXT PRIMARY KEY, uid TEXT, createdAt TIMESTAMP);

-- Signed-in browsers. The id is the SHA-256 of the token; the token itself is never stored.
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, uid TEXT, createdAt TIMESTAMP, expiresAt TIMESTAMP);
CREATE INDEX IF NOT EXISTS sessions_uid ON sessions (uid);

-- One-time sign-in links, also stored as a hash.
CREATE TABLE IF NOT EXISTS loginLinks (id TEXT PRIMARY KEY, emailEnc TEXT, app TEXT, eventId TEXT, expiresAt TIMESTAMP);

-- ---------- messages and certificates ----------

CREATE TABLE IF NOT EXISTS outbox (
  id TEXT PRIMARY KEY, eventId TEXT, channel TEXT, "to" JSON, template TEXT, vars JSON, priority INTEGER,
  status TEXT, attempts INTEGER, lastError TEXT, lockedBy TEXT, lockedAt TIMESTAMP, retryAt TIMESTAMP,
  createdAt TIMESTAMP, sentAt TIMESTAMP, skippedAt TIMESTAMP, text TEXT
);
CREATE INDEX IF NOT EXISTS outbox_queue ON outbox (status, priority, createdAt);
CREATE INDEX IF NOT EXISTS outbox_event ON outbox (eventId, status, createdAt);
CREATE INDEX IF NOT EXISTS outbox_person ON outbox (json_extract("to", '$.uid'), status);

CREATE TABLE IF NOT EXISTS templates (id TEXT PRIMARY KEY, channel TEXT, body TEXT, updatedAt TIMESTAMP);

CREATE TABLE IF NOT EXISTS certificates (
  id TEXT PRIMARY KEY, uid TEXT, eventId TEXT, type TEXT, issuedAt TIMESTAMP, name TEXT, eventName TEXT,
  rank INTEGER, teamName TEXT, revoked BOOLEAN
);
CREATE INDEX IF NOT EXISTS certificates_event ON certificates (eventId, type);

-- ---------- registrations and teams ----------

CREATE TABLE IF NOT EXISTS participants (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  name TEXT, college TEXT, registeredAt TIMESTAMP, status TEXT, eligibility JSON, teamId TEXT, track TEXT,
  slotId TEXT, roomId TEXT, seat TEXT, checkedInAt TIMESTAMP, checkinId TEXT, openToReplacement JSON,
  mergedInto TEXT, withdrawnAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS participants_team ON participants (event_id, teamId);
CREATE INDEX IF NOT EXISTS participants_status ON participants (event_id, status);
CREATE INDEX IF NOT EXISTS participants_slot ON participants (event_id, slotId);
CREATE INDEX IF NOT EXISTS participants_room ON participants (event_id, roomId);

CREATE TABLE IF NOT EXISTS teams (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  name TEXT, inviteCode TEXT, leaderUid TEXT, memberUids JSON, track TEXT, status TEXT, repo TEXT, createdAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS teams_invite ON teams (event_id, inviteCode);

CREATE TABLE IF NOT EXISTS teamChangeRequests (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  type TEXT, uid TEXT, teamId TEXT, status TEXT, reason TEXT, invitedBy TEXT, createdAt TIMESTAMP,
  decidedAt TIMESTAMP, decidedBy TEXT,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS duplicates (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  uidA TEXT, uidB TEXT, matchType TEXT, score REAL, status TEXT, detectedAt TIMESTAMP, keptUid TEXT,
  resolvedBy TEXT, reason TEXT,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS waitlist (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  position INTEGER, eligible BOOLEAN, status TEXT, registeredAt TIMESTAMP, offeredAt TIMESTAMP,
  offerExpiresAt TIMESTAMP, respondedAt TIMESTAMP, replacementId TEXT, teamId TEXT,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS replacements (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  teamId TEXT, vacantUid TEXT, candidates JSON, passed JSON, currentCandidate TEXT, inviteExpiresAt TIMESTAMP,
  acceptedUid TEXT, approvedBy TEXT, status TEXT, createdAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- ---------- arrival, rooms and event day ----------

CREATE TABLE IF NOT EXISTS slots (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  startAt TIMESTAMP, endAt TIMESTAMP, capacity INTEGER, booked INTEGER, rebalancedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS rooms (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  name TEXT, floor TEXT, capacity INTEGER, track TEXT, occupied INTEGER, mentorDesk BOOLEAN,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS checkins (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  participantId TEXT, volunteerUid TEXT, ts TIMESTAMP, note TEXT, undoneAt TIMESTAMP, undoneBy TEXT, undoReason TEXT,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS checkins_time ON checkins (event_id, ts);

CREATE TABLE IF NOT EXISTS food (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  uid TEXT, mealId TEXT, claimedAt TIMESTAMP, counter TEXT, volunteerUid TEXT,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS tickets (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  type TEXT, createdBy TEXT, roomId TEXT, text TEXT, assignedTo TEXT, status TEXT, createdAt TIMESTAMP,
  resolvedAt TIMESTAMP, resolution TEXT,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS tasks (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  title TEXT, assignedTo TEXT, shift TEXT, dueAt TIMESTAMP, status TEXT, notes TEXT, remindedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS volunteerPins (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  uid TEXT, createdAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS stats (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  registrations INTEGER, eligible INTEGER, flagged INTEGER, teams INTEGER, checkedIn INTEGER,
  arrivedBySlot JSON, roomOccupancy JSON, submissions INTEGER, outbox JSON, openTickets INTEGER, updatedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- ---------- schedule, problems, announcements ----------

CREATE TABLE IF NOT EXISTS schedule (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  title TEXT, startAt TIMESTAMP, endAt TIMESTAMP, location TEXT, audience JSON, updatedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS problems (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  track TEXT, title TEXT, body TEXT, releaseAt TIMESTAMP, released BOOLEAN, releasedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS announcements (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  title TEXT, body TEXT, audience JSON, emergency BOOLEAN, createdBy TEXT, createdAt TIMESTAMP,
  sentAt TIMESTAMP, seenCount INTEGER, recipients INTEGER,
  PRIMARY KEY (event_id, id)
);

-- parent_id is the announcement, id is the person who has seen it.
CREATE TABLE IF NOT EXISTS announcementSeen (
  event_id TEXT NOT NULL, parent_id TEXT NOT NULL, id TEXT NOT NULL, seenAt TIMESTAMP,
  PRIMARY KEY (event_id, parent_id, id),
  FOREIGN KEY (event_id, parent_id) REFERENCES announcements (event_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- ---------- mentors, travel and community ----------

CREATE TABLE IF NOT EXISTS mentorSlots (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  mentorUid TEXT, startAt TIMESTAMP, endAt TIMESTAMP, track TEXT, teamId TEXT, status TEXT, notes TEXT,
  bookedBy TEXT, topic TEXT, bookedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS mentor_slots_status ON mentorSlots (event_id, status, startAt);

CREATE TABLE IF NOT EXISTS progress (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  teamId TEXT, uid TEXT, text TEXT, createdAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- leftCircle: the person left their travel circle, so matching skips them until they save a new plan.
CREATE TABLE IF NOT EXISTS travelPlans (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  uid TEXT, city TEXT, route TEXT, mode TEXT, departAt TIMESTAMP, arriveAt TIMESTAMP, carpool BOOLEAN,
  leftCircle BOOLEAN, updatedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS circles (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  members JSON, route TEXT, city TEXT, mode TEXT, meetupPoint TEXT, meetupSetBy TEXT, carpool BOOLEAN,
  arriveFrom TIMESTAMP, arriveTo TIMESTAMP, updatedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- parent_id is the circle.
CREATE TABLE IF NOT EXISTS circleMessages (
  event_id TEXT NOT NULL, parent_id TEXT NOT NULL, id TEXT NOT NULL, uid TEXT, text TEXT, createdAt TIMESTAMP,
  PRIMARY KEY (event_id, parent_id, id),
  FOREIGN KEY (event_id, parent_id) REFERENCES circles (event_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

CREATE TABLE IF NOT EXISTS connections (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  fromUid TEXT, toUid TEXT, status TEXT, createdAt TIMESTAMP, respondedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- ---------- submissions and judging ----------

CREATE TABLE IF NOT EXISTS submissions (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  pptUrl TEXT, videoUrl TEXT, repo TEXT, description TEXT, submittedAt TIMESTAMP, submittedBy TEXT,
  version INTEGER, receiptId TEXT,
  PRIMARY KEY (event_id, id)
);

-- parent_id is the team, id is the version number.
CREATE TABLE IF NOT EXISTS submissionVersions (
  event_id TEXT NOT NULL, parent_id TEXT NOT NULL, id TEXT NOT NULL,
  pptUrl TEXT, videoUrl TEXT, repo TEXT, description TEXT, submittedAt TIMESTAMP, submittedBy TEXT,
  version INTEGER, receiptId TEXT,
  PRIMARY KEY (event_id, parent_id, id),
  FOREIGN KEY (event_id, parent_id) REFERENCES submissions (event_id, id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED
);

-- id is the judging round ("current" is the main one).
CREATE TABLE IF NOT EXISTS rubric (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  criteria JSON,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS judgeAssignments (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  teamIds JSON,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS scores (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  judgeUid TEXT, teamId TEXT, round TEXT, criteria JSON, total REAL, comment TEXT, locked BOOLEAN,
  lockedAt TIMESTAMP, updatedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS scores_round ON scores (event_id, round, locked);

CREATE TABLE IF NOT EXISTS leaderboard (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  round TEXT, teams JSON, outlierJudges JSON, consistency JSON, computedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- ---------- after the event ----------

CREATE TABLE IF NOT EXISTS rewards (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  prize TEXT, amount REAL, type TEXT, sponsor TEXT, winnerTeamId TEXT, dueAt TIMESTAMP, status TEXT,
  proofUrl TEXT, confirmedAt TIMESTAMP, confirmedBy TEXT, overdue BOOLEAN, overdueAt TIMESTAMP, history JSON,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS complaints (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  rewardId TEXT, uid TEXT, text TEXT, evidenceUrls JSON, status TEXT, deadline TIMESTAMP, history JSON,
  createdAt TIMESTAMP, escalatedAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

CREATE TABLE IF NOT EXISTS ratings (
  event_id TEXT NOT NULL REFERENCES events (id) ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED, id TEXT NOT NULL,
  uid TEXT, scores JSON, text TEXT, response TEXT, respondedBy TEXT, createdAt TIMESTAMP,
  PRIMARY KEY (event_id, id)
);

-- Every admin change. Rows are only ever added. "_global" holds changes that belong to no event.
CREATE TABLE IF NOT EXISTS audit (
  event_id TEXT NOT NULL, id TEXT NOT NULL,
  actor TEXT, action TEXT, target TEXT, "before" JSON, "after" JSON, reason TEXT, ts TIMESTAMP,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS audit_time ON audit (event_id, ts);
CREATE INDEX IF NOT EXISTS audit_target ON audit (event_id, target, ts);
