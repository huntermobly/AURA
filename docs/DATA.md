# AURA data structure

The database is **SQLite**, in one file on this computer: `apps/server/data/aura.db`.
Only the server opens it. The apps go through the API.

- **Tables:** [`apps/server/src/core/schema.sql`](../apps/server/src/core/schema.sql). The server runs this file every time it starts, so every statement in it must be safe to repeat.
- **Shapes of the rows:** [`packages/shared/src/schemas.ts`](../packages/shared/src/schemas.ts) (zod).
- **Queries:** `apps/server/src/core/db.ts`. `col(eventId, "teams")` gives the rows of one event; `db.collection("users")` a table that belongs to no event. All values are passed as parameters, never put into the SQL text.

You can look at the data with any SQLite program:

```bash
sqlite3 -readonly apps/server/data/aura.db "SELECT id, name, status FROM participants LIMIT 5"
```

## Tables that belong to no event

| Table | ID | Notes |
|---|---|---|
| `events` | generated | `code` (the student app finds its event by it), dates, team limits, `deadlines`, `rounds`, `meals`, `content` (what the student app's Event page shows). |
| `users` | generated | Staff and students. Emails are encrypted (`emailEnc`), with a keyed hash (`emailHash`) to look them up. `passwordHash` is salted scrypt, and empty for an imported student who hasn't made a password yet. `mentorTracks` is for mentors. |
| `uniqueKeys` | `email_<hash>` | One account per email. Written in the same transaction as the user. |
| `sessions` | SHA-256 of the token | Signed-in browsers, 30 days. The token itself is never stored. |
| `testLogins` | `demo` | The password `npm run seed` made for the demo accounts, which the sign-in pages show. Empty without demo data. |
| `outbox` | `<dedupeKey>_<uid>` | Messages: `to.uid`, `template`, `vars`, `priority` (0 = emergency), `status`, and `text` once sent. The fixed ID means nobody gets the same message twice. |
| `templates` | template name | Message texts with `{{var}}` placeholders. Defaults: `core/templates.ts`. |
| `certificates` | 12-character code | Checked at `/api/public/certificates/:id`. |

## Tables that belong to an event

Their key is `(event_id, id)`. Deleting an event deletes all its rows.

| Table | ID | Notes |
|---|---|---|
| `participants` | user ID | `status`, `eligibility{result,reason,override}`, `teamId`, `slotId`, `roomId`, `seat`, `checkedInAt`, `mergedInto`, `withdrawnAt`. `name` and `college` are copied here for filtering. |
| `teams` | generated | `memberUids`, `leaderUid`, `inviteCode`, `status` forming/locked. |
| `teamChangeRequests` | generated | Join, leave and replace requests. `invitedBy` marks an invitation from a team leader. |
| `duplicates` | both user IDs, sorted | Searching again never brings back a dismissed pair. |
| `waitlist` | user ID | `position`, `status`, `offerExpiresAt`; `replacementId` when a replacement made the offer. |
| `replacements` | generated | `candidates`, `currentCandidate`, `inviteExpiresAt`, `passed`, `acceptedUid`. |
| `slots`, `rooms` | generated | `booked` and `occupied` are changed in the same transaction as the person. |
| `checkins` | generated | Who checked in, by which volunteer, and `undoneAt`/`undoReason`. |
| `stats` | `live` | The dashboard's numbers. |
| `schedule` | generated | `audience{type,ids}`. |
| `problems` | generated | Students see one when it is `released`. |
| `announcements`, `announcementSeen` | generated; announcement + user ID | `recipients`, `seenCount`. |
| `mentorSlots` | mentor + start time | `teamId`, `status`, `topic`, `notes`. |
| `progress`, `tickets`, `tasks` | generated | Team updates, help requests and volunteer tasks. `remindedAt` makes a task reminder happen once. |
| `food` | user ID + meal | Created, never overwritten: one claim per meal. |
| `travelPlans` | user ID | `leftCircle`: the person left their circle, so matching skips them. |
| `circles`, `circleMessages` | city + mode + number; generated | Travel groups and their chat. |
| `connections` | both user IDs | `status` pending/accepted/declined. |
| `submissions`, `submissionVersions` | team ID; team ID + version | The latest version, and every version. |
| `rubric` | `current` or a round ID | Weights total 100. Frozen once a score in that round is locked. |
| `judgeAssignments` | judge's user ID | `teamIds`. |
| `scores` | judge + team (+ round) | `criteria`, `total` (0–100), `locked`. |
| `leaderboard` | `current` or a round ID | `teams[]`, `outlierJudges[]`, `consistency[]`. |
| `rewards` | generated | `status`, `history[]`, `overdue`, `proofUrl`. |
| `complaints` | generated | `deadline`, `history[]`, `escalatedAt`. |
| `ratings` | user ID | One per person, after the event. |
| `audit` | generated | Every staff change: `actor`, `action`, `target`, `before`, `after`, `reason`. Rows are only added. |

## Rules

- **Dates** are milliseconds in the database, `Timestamp` in the server code and ISO strings in the API.
- **Lists and nested values** are JSON columns. A list of people inside a row (`memberUids`) is changed only together with the person's own row, in one transaction.
- **Transactions** read first and write after, and run one at a time.
- **A new column** goes into `schema.sql` and `schemas.ts`. A database made earlier doesn't get it: run `npm run seed` on a new `apps/server/data/` folder, or add it with `ALTER TABLE`.
- **Fixed IDs** wherever a second row would be a mistake: messages, meals, scores, mentor slots, duplicate pairs.
