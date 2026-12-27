# What works today

This page replaces the earlier checklists, which disagreed with each other. Those are kept in [archive/](archive/). They describe features that no longer exist.

## Student app

- Making an account, and signing in with an email address and a password
- Registration with a photo, eligibility result, and a request to check it again
- Teams: create, join by code, invite, leave, withdraw, replacements and the waitlist
- Teammate suggestions and connections
- Travel plans and travel circles with chat, arrival slots, room and seat
- Schedule, announcements, problem statements and messages
- Mentor booking, progress updates, help requests, meals and the venue map
- Submissions with versions and receipts
- Results, scores, certificates, rewards, complaints and ratings
- English and Hindi, light and dark, and the last loaded pages without a connection to the server

## Admin app

- Signing in with an email address and a password, for every role
- Organizers set the passwords of their staff and students
- Events, staff, the student app's Event page and the venue map
- Registrations, CSV import, duplicates, eligibility, teams, replacements and the waitlist
- Slots, rooms and automatic room assignment
- Check-in by name, with undo, and the meal counter
- Schedule, problem statements and announcements
- Mentors, volunteer tasks and help requests
- Judging in several rounds, scores, leaderboard and publishing the results
- Submissions, certificates, rewards, complaints and ratings
- Dashboard, analytics, CSV and PDF exports, and the audit log

## Removed on purpose

Firebase, sign-in links, volunteer PINs, phone numbers and phone sign-in, digital IDs, QR codes and the scanner, WhatsApp, email sending, AI features, cloud storage, hosting and push notifications.

## How it is tested

| Check | What it covers |
|---|---|
| `npm test` | Encryption, passwords, message rules, name matching, menus, form rules, the test logins on the sign-in pages, the student app's sign-in token, and that every text has a Hindi version |
| `npm run test:db` | The whole API with the SQL database: sign-in, roles, and the rules of every feature above |
| `npm run test:e2e` | Both apps in a real browser: sign-in, every page, the menus of each role, and a volunteer checking someone in by name |
| `npm run load` | 300 students using the app at once |

GitHub runs all of them except the browser and load tests on every push.

## Known limits

- It runs on one computer, and only that computer can open it. Other people can't connect from their own devices.
- An imported student has no password until they choose **Create an account**. Until then, anyone at this computer who knows the email address can do that for them.
- Both sign-in pages show the test accounts and their password. They only exist in the demo data.
- Messages appear inside the student app only, under Announcements. Nothing is sent by email or to a phone.
- There is no Messages page and no notification bell. Staff can't see their task reminders, alerts and announcements, and organizers can't look up messages or retry failed ones.
- The Hindi texts were not checked by a native speaker.
