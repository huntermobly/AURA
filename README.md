# AURA

Hackathon operations platform that runs entirely on your own computer: no online accounts, no API keys, no `.env` files and no internet once it is installed. Students register, form teams, book arrival slots, submit projects and see results. Organizers, volunteers, mentors and judges run the event from a second app.

## What it does

**Student app:** register for the event, create or join a team, plan travel, book an arrival slot, read the schedule, announcements and problem statements, book mentors, submit the project, and see results, certificates and rewards. It works in English and Hindi.

**Admin app:** set up events and staff, import registrations, check duplicates and eligibility, manage teams and the waitlist, assign rooms, check people in, send announcements, run the judging, publish results and export data.

**Not there right now:** a Messages page and a notification bell. Students read their messages under Announcements. Staff can't read their task reminders, alerts and announcements in the app.

[docs/STATUS.md](docs/STATUS.md) has the full list of what works and the known limits.

## Latest changes (December 2026)

- The data is in a SQL database on your computer instead of Firebase, and everything runs offline.
- Everyone signs in with an email address and a password. Sign-in links, phone sign-in, QR codes, WhatsApp and the AI features were removed.
- The password of the test accounts is made on each computer and isn't stored in the repo.
- The students, colleges and sponsors in the demo data are made up.
- The admin app's Messages page and the notification bells in both apps were removed because they were incomplete.

## Repo layout

```
apps/admin          Admin app for staff (Vite + React + TypeScript), port 5173
apps/participant    Student app (Vite + React + TypeScript), port 5174
apps/server         API server (Express) with the SQL database, port 3000
packages/shared     Types, form rules and settings used by all three
packages/ui         Shared React components
scripts/            Demo data, load test and the `npm run dev` starter
e2e/                Browser tests (Playwright)
docs/               STATUS.md (what works), API.md, PARTICIPANT-API.md, DATA.md (tables)
```

The database is SQLite, which is built into Node.js, so there is nothing else to install. Its tables are in [apps/server/src/core/schema.sql](apps/server/src/core/schema.sql).

## First-time setup

1. Install **Node.js 22.13 or newer**. It comes with **npm**, which installs everything else.
2. Clone the repo and run `npm install`. After this step AURA needs no internet. Only the optional browser tests download a browser once.
3. Run `npm run seed -- --pipeline` to load the demo data: 200 made-up students, 50 teams and 10 rooms.
4. Run `npm run dev`.

| What | Address |
|---|---|
| Admin app | http://localhost:5173 |
| Student app | http://localhost:5174 |
| API server | http://localhost:3000 |

All of them accept connections from this computer only.

### The API server

The two apps are only the screens. When someone signs in, registers or joins a team, the app asks the API server to do it. The server checks the rules, saves the data in the SQL database and sends the answer back.

- Only the two apps use it. http://localhost:3000 has no page of its own, so opening it shows an error, and that is normal.
- To check that it is running, open http://localhost:3000/api/public/health. It shows `{"status":"ok","database":"ok"}`.
- It needs no internet and no API keys. "API" only means how the apps talk to the server.
- `npm run dev` starts it together with both apps.
- Its code is in `apps/server`, written in TypeScript with Express. Its routes are listed in [docs/API.md](docs/API.md) and [docs/PARTICIPANT-API.md](docs/PARTICIPANT-API.md).

### Signing in

Everyone signs in with an email address and a password. Staff use the admin app, http://localhost:5173, and students the student app, http://localhost:5174.

These test accounts exist only in the demo data on your computer. They share one password: `npm run seed` makes a new one every time and prints it, and both sign-in pages show it.

| Who | App | Email |
|---|---|---|
| Super admin | Admin | `superadmin@aura.test` |
| Organizer | Admin | `organizer1@aura.test` |
| Volunteer | Admin | `volunteer1@aura.test` |
| Mentor | Admin | `mentor1@aura.test` |
| Judge | Admin | `judge1@aura.test` |
| Student | Student | `participant@aura.test` |

- A new student chooses **Create an account** in the student app.
- Organizers add staff, with a first password, on the Staff page.
- AURA sends no email. If someone forgets their password, an organizer sets a new one: on the Staff page, or by opening the student on the Participants page. An organizer's own password is set by the super admin, and the super admin's with `npm run superadmin -- <email> <password>`.

### Where data is kept

Everything is in `apps/server/data/`, which Git ignores:

| File | What is in it |
|---|---|
| `aura.db` | The SQL database |
| `uploads/` | Photos, decks, videos and other uploaded files |
| `keys.json` | This computer's own encryption keys, made on first start |

To start again from nothing, stop `npm run dev` and delete the whole folder. The keys can only read the database they were made with, so never delete just one of them.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Server and both apps |
| `npm run seed [-- --pipeline]` | Empty the database and load demo data (`--pipeline` also finds duplicates, checks eligibility and assigns rooms) |
| `npm run superadmin -- <email> <password>` | Make an account the super admin and set its password |
| `npm test` | Unit tests |
| `npm run test:db` | Tests of the whole API, each with its own database in memory |
| `npm run test:e2e` | Browser tests of both apps (needs `npm run seed -- --pipeline` and `npm run dev` first; one-time `npx playwright install chromium`) |
| `npm run load -- [event code]` | 300 students using the running app at once (start `npm run dev` first; the test students are deleted at the end) |
| `npm run typecheck` / `npm run lint` / `npm run format` | TypeScript, ESLint and Prettier |
| `npm run build` | Production build of both apps |

GitHub runs the lint, type, unit, database and build checks on every push.

## Rules

- Keep it offline: no API keys, passwords or `.env` files, and no calls to other computers. Addresses and settings are in `packages/shared/src/local.ts`.
- Never commit `apps/server/data/`: it holds the database, uploads and keys.
- A new column goes into `schema.sql` and `packages/shared/src/schemas.ts`. The database refuses columns it doesn't know.

## License

[Apache 2.0](LICENSE)
