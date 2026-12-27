# AURA API

Base URL: `http://localhost:3000` (the two Vite apps pass `/api` on to it).
Request and response bodies are JSON. Dates go both ways as ISO strings. Request
schemas live in `packages/shared/src/api.ts`: use them for form validation, so the
app and the server agree.

The routes of the student app are in [PARTICIPANT-API.md](PARTICIPANT-API.md). The
tables behind all of them are in [DATA.md](DATA.md).

## Signing in

`app` is `"admin"` or `"participant"`: staff can't sign in to the student app, and
students can't sign in to the admin app.

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/api/auth/password` | `{ app, email, password }` | `{ token }` |
| POST | `/api/auth/link` | `{ app, email, eventId? }` | `{ link }`: a one-time link for the page to show. Nothing is emailed. It works for 15 minutes. |
| POST | `/api/auth/link/open` | `{ token }` (from the link) | `{ token, existing }`. For a student without an account, this makes one. |
| POST | `/api/admin/auth/volunteer-login` | `{ eventCode, pin }` | `{ token }` |
| GET | `/api/auth/me` | | `{ uid, name, email, role, eventId }` |
| POST | `/api/auth/logout` | | `204` |

Send the token with every other request:

```
Authorization: Bearer <token>
```

It works for 30 days. The role and event are read from the database on every
request, so a change of role, or turning an account off, applies at once. The super
admin has `eventId: "*"` and can do everything. Routes under `/events/:eventId`
reject accounts from other events.

| Error | When |
|---|---|
| 401 `BAD_LOGIN` | Wrong email, password, event code or PIN |
| 401 `BAD_LINK` | The link was used already, or has expired |
| 403 `STAFF_ACCOUNT`, `STUDENT_ACCOUNT` | Wrong app for this account |
| 403 `DISABLED` | An organizer turned the account off |
| 404 `NO_ACCOUNT` | No staff account has this email |
| 409 `USE_PASSWORD` | The account has a password, so it can't use a link |

## Errors

```json
{ "error": "VALIDATION", "message": "Invalid input", "details": { ... } }
```

| Status | `error` | When |
|---|---|---|
| 400 | `VALIDATION`, `BAD_REQUEST`, `BAD_JSON` | Bad input (`details` has per-field messages for `VALIDATION`) |
| 401 | `UNAUTHENTICATED`, `BAD_LOGIN`, `BAD_LINK` | Not signed in, or a wrong password, PIN or link |
| 403 | `FORBIDDEN` | Wrong role or wrong event |
| 404 | `NOT_FOUND` | |
| 409 | `CONFLICT` | State doesn't allow it (team locked, room full, already merged, …) |
| 429 | `RATE_LIMITED` | Sign-in: 10 attempts per 15 minutes |

## Pagination

List routes take `?limit=25&after=<next>` and return `{ items, next }`; `next` is
`null` on the last page.

## Reasons

Every admin change is written to the audit log. Overrides, merges, moves, revokes
and force changes require `reason` (at least 3 characters).

---

## Routes

Roles: **SA** super admin, **O** organizer, **V** volunteer, **M** mentor. SA can call everything.

### Public

| Method | Path | Notes |
|---|---|---|
| GET | `/api/public/health` | `{ status, database }` |
| GET | `/uploads/…` | Uploaded files. The names can't be guessed. |

### Staff (D5) — `/api/admin/staff`

| Method | Path | Who | Body / notes |
|---|---|---|---|
| POST | `/` | O | `{ email, name, role, eventId? }`. Organizers create volunteer/mentor/judge in their own event; only SA creates organizers. |
| GET | `/` | O | `{ items: [{ uid, name, email, role, eventId, disabled, hasPin }] }` |
| PATCH | `/:uid/role` | O | `{ role, reason }`. Applies at once. |
| POST | `/:uid/disable` | O | `{ disabled, reason }`. Signs the person out everywhere. |
| POST | `/:uid/pin` | O | Volunteers only. Returns `{ pin }` once; show it, it can't be read again (issue a new one instead). |

### Events (D6) — `/api/admin/events`

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `/` | SA | `EventBody`. Also creates `stats/live`. `code` is what volunteers type at login. |
| GET | `/` | any | SA: all events; others: their own. |
| GET | `/:eventId` | any in event | |
| PATCH | `/:eventId` | O | Any subset of `EventBody` (not `code`). |

### Per event — `/api/admin/events/:eventId/...`

**Participant page content**

| Method | Path | Who | Notes |
|---|---|---|---|
| PUT | `content` | O | Replaces the event's `content`: `{ venue, tagline, rulesUrl, rules[], prizes[{ place, prize, tone }], alumni[{ name, year, now }], map: { imageUrl, markers[{ layer: rooms\|food\|wash\|mentor\|gate, label, x, y }] } }`. `x`/`y` are percentages of the map image. The map image and the rules PDF must be uploaded through `uploads/venue`. Shown in the student app; edited on Overview → Participant page. |

**Registrations and duplicates (D8)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `participants` | O, V | Filters: `name` (any part of it), `status`, `college`, `track`, `teamId`. |
| GET | `participants/:uid` | O, V | Adds `profile` (email **masked for volunteers**) and `audit` (organizers only). |
| POST | `registrations/import` | O | `{ csv }`. Columns: `name,email,college,year,city,skills,githubUsername,track,teamName` (skills split by `;` or `\|`). Returns `{ created, teamsCreated, errors: [{ row, message }], duplicatesFound }`. |
| POST | `duplicates/detect` | O | Re-runs detection. |
| GET | `duplicates?status=open` | O | `{ uidA, uidB, matchType: email\|fuzzy, score, status }` |
| POST | `duplicates/:id/merge` | O | `{ reason }` → `{ kept, merged }`. Keeps the earlier registration. |
| POST | `duplicates/:id/dismiss` | O | `{ reason }` |

**Eligibility (D9)**

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `eligibility/run` | O | `{ uid? }` → `{ eligible, flagged, rejected, changed, skipped }`. Overrides are kept. |
| POST | `participants/:uid/eligibility` | O | `{ result, reason }` — manual override. |

**Teams (D10)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `teams` | O, M | Filters: `status`, `track`. |
| GET | `teams/:teamId` | O, M | Includes `members`. |
| GET | `team-requests?status=pending` | O | |
| POST | `team-requests/:id/decision` | O | `{ decision: approved\|rejected, reason? }`. Approving is blocked after the team lock. |
| POST | `teams/:teamId/members` | O | `{ uid, reason }` force add (works on locked teams). |
| DELETE | `teams/:teamId/members/:uid` | O | `{ reason }` force remove. |
| POST | `teams/lock` | O | Lock now instead of waiting for the deadline (a cron job locks at `deadlines.teamLock`). |

**Waitlist and replacements (D11)**

| Method | Path | Who | Notes |
|---|---|---|---|
| POST | `teams/:teamId/withdraw` | O | `{ uid, reason }` → the replacement record; the best candidate is invited immediately. |
| GET | `replacements?status=` | O | `status`: searching, invited, waitlist, accepted, approved, failed. `currentCandidate` + `inviteExpiresAt` drive the countdown. |
| POST | `replacements/:id/approve` | O | After the candidate accepts. |
| GET | `waitlist` | O | Ordered by `position` (eligible people first, then registration time). |
| POST | `waitlist` | O | `{ uids }` → `{ added, skipped: [{ uid, reason }] }`. Skips people in a team, merged or rejected records and open entries. Someone whose offer ran out can be added again. |
| POST | `waitlist/recompute` | O | |
| POST | `waitlist/:uid/offer` | O | Sets `offerExpiresAt` (same window as replacement invites); unanswered offers expire by cron. |

**Slots, rooms, allotment (D12)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET/POST | `slots` | O (GET: O, V) | `{ startAt, endAt, capacity }` |
| PATCH/DELETE | `slots/:id` | O | Can't shrink below `booked` or delete a booked slot. |
| GET/POST | `rooms` | O (GET: O, V, M) | `{ name, floor, capacity, track?, mentorDesk }` |
| PATCH/DELETE | `rooms/:id` | O | |
| POST | `allotment/run` | O | → `{ assigned, groups, unassigned, capacityViolations, splitTeams }` |
| POST | `allotment/rebalance` | O | Also runs every 5 minutes by cron. |
| POST | `participants/:uid/move` | O | `{ roomId, reason }` |

**Check-in (D14)**

A volunteer finds the person by name (`participants?name=`) and checks them in.

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `checkins?filter=` | O, V | `all`, `active`, `undone`; newest first. |
| POST | `checkins` | V, O | `{ participantId, note? }` → `201 { ok, name, room, seat }`. 409 when they are already checked in, withdrew or were rejected. |
| POST | `checkins/:id/undo` | O | `{ reason }`. The entry stays in the list, marked as undone. |

**Stats (D15)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `stats` | O | The live counts. The dashboard asks for them every 10 seconds. |
| POST | `stats/recompute` | O | Full recount. Also runs nightly at 03:00 IST. |

**Schedule (D16)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `schedule` | O, V, M, J | |
| POST | `schedule` | O | `{ title, startAt, endAt, location?, audience: { type: all\|track\|room\|team\|role, ids } }` → `{ id, notified }` |
| PATCH | `schedule/:id` | O | Same body. Notifies the old **and** new audience. |
| DELETE | `schedule/:id` | O | Sends a cancellation. |
| POST | `schedule/preview-audience` | O | `{ audience }` → `{ count }` for the "who will be notified" preview. |

**Problem statements (D17)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `problems` | O, M, J | |
| POST/PATCH | `problems`, `problems/:id` | O | `{ track, title, body, releaseAt }`. After release only title/body can change. |
| DELETE | `problems/:id` | O | Not after release. |
| POST | `problems/:id/release` | O | Release now. Otherwise a cron job releases at `releaseAt` and notifies the track. |

**Announcements (D18)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `announcements` | O | Newest first, with `recipients`, `seenCount`, `seenPct`. |
| POST | `announcements` | O | `{ title, body, audience, emergency }` → `{ id, recipients, queued }`. Emergency = priority 0. |
| POST | `announcements/preview-audience` | O | `{ audience }` → `{ count }` |

**Messages (D19)**

Messages wait in the outbox until the server delivers them inside the student app
(`messages/delivery.ts`, every 3 seconds).

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `outbox/status` | O | `{ counts: { queued, sending, sent, failed } }` |
| GET | `my-messages` | any staff | `{ items: [{ id, text, sentAt }] }`: the caller's own reminders, alerts and announcements. |
| GET | `outbox/messages` | O | Filters `status`, `template`, `uid`; paginated, newest first. |
| POST | `outbox/:id/retry` | O | Failed → queued. |
| GET | `/api/admin/templates` | O | All templates, with `isDefault`. |
| PUT | `/api/admin/templates/:id` | O | `{ channel, body }` |
| POST | `/api/admin/templates/defaults` | O | Creates missing defaults (also done at server start). |

**Mentors (D20)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `mentors` | O | With `tracks`, `slots`, `booked`. |
| PUT | `mentors/:uid/tracks` | O | `{ tracks }` |
| POST | `mentors/:uid/availability` | O, the mentor | `{ windows: [{ startAt, endAt }], slotMinutes = 15 }` → `{ created }` (re-sending creates no duplicates). |
| GET | `mentor-slots?mentorUid=&status=` | O, M (own only) | Time order. |
| PATCH | `mentor-slots/:id/notes` | O, the mentor | `{ notes }` |
| GET | `teams/:teamId/progress` | O, M | `{ progress, mentorNotes }` |

**Volunteer operations (D21)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `tasks` | O (all), V (own) | |
| POST | `tasks` | O | `{ title, assignedTo?, shift?, dueAt? }`. One reminder 30 min before `dueAt`. |
| PATCH | `tasks/:id` | O; V own (status/notes) | |
| GET | `tickets?status=` | O, V | |
| POST | `tickets/:id/assign` | O; V (claim for self) | `{ assignedTo }` |
| POST | `tickets/:id/resolve` | O; V (if claimed) | `{ resolution }` |
| GET/PUT | `food/config` | GET O, V; PUT O | `{ meals: [{ id, name, startAt, endAt }], counters }` |
| POST | `food/claim` | V, O | `{ participantId, mealId, counter }` → `{ ok, name, meal }`. 409 when the person isn't checked in, 409 `ALREADY_CLAIMED` (with `details.claimedAt/counter`), 409 `MEAL_NOT_ACTIVE`. |
| GET | `food/stats` | O | Claims per meal. |

**Judging (D22, D24)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET/PUT | `rubric/:round` | GET O, J; PUT O | `{ criteria: [{ id, name, weight, max }] }`, weights total 100. Frozen once a score in that round is locked. Default round: `current`. |
| GET | `judges` | O | With `teamIds`. |
| PUT | `judges/:uid/assignments` | O | `{ teamIds }` |
| POST | `judges/auto-assign` | O | `{ judgesPerTeam = 2 }` → `{ loads }` (balanced within one team). |
| GET | `rounds` | O, J | `{ items: [{ id, name, hasRubric }] }`: the main round and the event's other rounds. |
| GET | `scores?round=` | O (all), J (own) | |
| PUT | `scores/:teamId` | J (assigned teams); O with `?judgeUid=` | `{ criteria, comment?, submit, reason?, round }` → `{ total, locked }`. `submit: true` locks. Changing a locked score needs `reason` (audited). |
| GET | `leaderboard?round=` | O, J | `{ teams: [{ rank, teamId, teamName, total, breakdown, judges }], outlierJudges, consistency }` |
| POST | `leaderboard/recompute?round=` | O | Also recomputed whenever a score locks. |
| GET | `judging/consistency?round=` | O | Per judge: `average`, `count`, `z`; outliers at \|z\| ≥ 1.5. |
| POST | `results/visibility` | O | `{ visible }` |
| POST | `results/publish` | O | Makes the leaderboard visible and notifies everyone. |

**Submissions (D23)**

| Method | Path | Who | Notes |
|---|---|---|---|
| PUT | `submissions/settings` | O | `{ deadline?, locked? }` |
| GET | `submissions` | O; J (assigned) | Summary list. |
| GET | `submissions/:teamId` | O; J (assigned) | Full record with `versions`. |

**Certificates (D25)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `certificates` | O | |
| POST | `certificates/issue` | O | `{ type: participation\|winner\|mentor, uids?, topTeams = 3 }`. Participation = checked-in people; winner = top teams' members; never issued twice. |
| GET | `/api/public/certificates/:id` | public | `{ valid, type, name, eventName, rank, teamName, issuedAt }` |
| GET | `/api/public/certificates/:id/pdf` | public | The PDF, generated on demand. |

**RewardLink, complaints, ratings (D26)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET/POST | `rewards` | O | `{ prize, amount?, type, sponsor?, winnerTeamId?, dueAt }` |
| PATCH | `rewards/:id` | O | Any subset; a new future `dueAt` clears `overdue`. |
| POST | `rewards/:id/status` | O | `{ status, note? }`. Announced → Verified → Processing → Delivered; Disputed from any; Delivered needs proof. |
| POST | `uploads/:folder?name=` | O | `folder`: reward-proofs, complaint-evidence, venue. The file itself is the request body → `{ url }`. |
| POST | `rewards/:id/proof` | O | `{ proofUrl }` — must be a file from `uploads`. |
| GET | `complaints?status=` | O | |
| POST | `complaints/:id/respond` | O | `{ note, status? }`. Cron escalates unresolved complaints past `deadline`. |
| GET | `ratings` | O | `{ count, averages, items }` |
| POST | `ratings/:uid/response` | O | `{ response }` |

**Exports and analytics (D27, D28)**

| Method | Path | Who | Notes |
|---|---|---|---|
| GET | `exports/{attendance,teams,eligibility,checkins,scores,leaderboard,rewards,audit}.csv` | O | UTF-8 with BOM, CRLF — opens directly in Excel. |
| GET | `exports/summary.pdf` | O | One-page event summary. |
| GET | `analytics` | O | `funnel`, `statusCounts`, `attendanceBySlot`, `attendanceRate`, `noShowRate`, `messageDeliveryRate`, `averageJudgeSpread`, `ratings`. |

### Jobs that run on a schedule

| Every | Job |
|---|---|
| 1 min | team lock at its deadline, replacement invite and waitlist offer expiry, problem release, task and mentor reminders, announcement seen counts |
| 5 min | room rebalance after each slot |
| 10 min | overdue rewards, complaint escalation |
| 30 min | travel circles |
| 1 h | removal of old sign-ins and links |
| 3 h | progress update reminders |
| 03:00 IST | full recount of the live numbers |

Messages are delivered every 3 seconds.

## Server functions to reuse

| Need | Call |
|---|---|
| Find or make an account, start a session | `findAccount`, `saveAccount`, `startSession` in `core/accounts.ts` |
| Withdraw, accept or decline a replacement | `onWithdraw`, `accept`, `decline` in `admin/replacement/replacement.service.ts` |
| Accept or decline a waitlist seat offer | `respondToOffer(eventId, uid, accepted)` in `admin/replacement/waitlist.ts` (offers with a `replacementId` go through `accept`/`decline` instead) |
| Seat a late slot booking | `allotOne(eventId, uid)` in `admin/allotment/allotment.service.ts` |
| Team join/leave inside a transaction | `addMemberTx`, `removeMemberTx` in `admin/teams/membership.ts` |
| Eligibility for a new registration | `runEligibility(eventId, uid)` in `admin/eligibility/engine.ts` |
| Duplicates after registration | `detectDuplicates(eventId)` in `admin/registrations/duplicates.ts` |
| Queue a message | `enqueue({ channel, uid, template, vars, dedupeKey, eventId })` in `core/outbox.ts` |
| Store and look up an email | `emailFields` in `core/accounts.ts`; `encrypt`, `decrypt`, `hashEmail` in `core/crypto.ts` |
| Save an uploaded file | `saveUpload(req, eventId, folder)` in `core/uploads.ts`; `isLocalUploadUrl` in `@aura/shared/local` |
| Limit how often a route can be tried | `strictLimiter` in `core/rateLimit.ts` (10 per 15 minutes) |

All messages and their default text: `DEFAULT_TEMPLATES` in `core/templates.ts`.
