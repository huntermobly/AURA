# AURA

Hackathon operations platform that runs entirely on your own computer: no online accounts, no API keys, no `.env` files and no internet once it is installed. Students register, form teams, book arrival slots, submit projects and see results. Organizers, volunteers, mentors and judges run the event from a second app.

## Repo layout

```
apps/admin          Admin app for staff (Vite + React + TypeScript), port 5173
apps/participant    Student app (Vite + React + TypeScript), port 5174
apps/server         API server (Express) with the SQL database, port 3000
packages/shared     Types, form rules and settings used by all three
packages/ui         Shared React components
scripts/            Demo data, load test and the `pnpm dev` starter
e2e/                Browser tests (Playwright)
docs/               STATUS.md (what works), API.md, PARTICIPANT-API.md, DATA.md (tables)
collabs/            The original build plan and task lists, kept as a record
```

The database is SQLite, which is built into Node.js, so there is nothing else to install. Its tables are in [apps/server/src/core/schema.sql](apps/server/src/core/schema.sql).

## First-time setup

1. Install **Node.js 22.13 or newer** and **pnpm**. `corepack enable` turns on the pnpm that comes with Node.js; `npm i -g pnpm` works too.
2. Clone the repo and run `pnpm install`. This is the only step that needs the internet.
3. Run `pnpm seed --pipeline` to load the demo data.
4. Run `pnpm dev`.

| What | Address |
|---|---|
| Admin app | http://localhost:5173 |
| Student app | http://localhost:5174 |
| API server | http://localhost:3000 |

All of them accept connections from this computer only.

### Signing in

Everyone signs in with an email address and a password. Staff use the admin app, http://localhost:5173, and students the student app, http://localhost:5174.

These test accounts exist only in the demo data on your computer. They share one password: `pnpm seed` makes a new one every time and prints it, and both sign-in pages show it.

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
- AURA sends no email. If someone forgets their password, an organizer sets a new one: on the Staff page, or by opening the student on the Participants page. An organizer's own password is set by the super admin, and the super admin's with `pnpm superadmin <email> <password>`.

### Where data is kept

Everything is in `apps/server/data/`, which Git ignores:

| File | What is in it |
|---|---|
| `aura.db` | The SQL database |
| `uploads/` | Photos, decks, videos and other uploaded files |
| `keys.json` | This computer's own encryption keys, made on first start |

To start again from nothing, stop `pnpm dev` and delete the whole folder. The keys can only read the database they were made with, so never delete just one of them.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Server and both apps |
| `pnpm seed [--pipeline]` | Empty the database and load demo data (`--pipeline` also finds duplicates, checks eligibility and assigns rooms) |
| `pnpm superadmin <email> <password>` | Make an account the super admin and set its password |
| `pnpm test` | Unit tests |
| `pnpm test:db` | Tests of the whole API, each with its own database in memory |
| `pnpm test:e2e` | Browser tests of both apps (needs `pnpm seed --pipeline` and `pnpm dev` first; one-time `npx playwright install chromium`) |
| `pnpm load [event code]` | 300 students using the running app at once (start `pnpm dev` first; the test students are deleted at the end) |
| `pnpm typecheck` / `pnpm lint` / `pnpm format` | TypeScript, ESLint and Prettier |
| `pnpm build` | Production build of both apps |

GitHub runs the lint, type, unit, database and build checks on every push.

## Rules

- Keep it offline: no API keys, passwords or `.env` files, and no calls to other computers. Addresses and settings are in `packages/shared/src/local.ts`.
- Never commit `apps/server/data/`: it holds the database, uploads and keys.
- A new column goes into `schema.sql` and `packages/shared/src/schemas.ts`. The database refuses columns it doesn't know.

## License

[Apache 2.0](LICENSE)
