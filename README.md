# AURA

Hackathon operations platform that runs entirely on your own computer: no accounts, no API keys, no `.env` files and no internet once it is installed. The original build plan is in [docs/HACKOS-build-plan.md](docs/HACKOS-build-plan.md).

## Repo layout

```
apps/admin          Admin Portal (Vite + React + TS), port 5173
apps/participant    Participant Portal (Vite + React + TS), port 5174
apps/server         Express + firebase-admin API, port 3000
packages/shared     Types, zod schemas, enums, crypto (used by all three apps)
packages/ui         Shared React components and design tokens
firebase/           Firestore rules and indexes
scripts/            Seed, simulation and local emulator scripts
docs/               Build plan, API.md (routes), DATA.md (collections, frozen)
```

## First-time setup

1. Install **Node.js 22+**, **pnpm** (`npm i -g pnpm`) and **Java 21** (the Firestore emulator needs it).
2. Clone the repo and run `pnpm install`.
3. Run `pnpm dev`. When it says `All emulators ready`, run `pnpm seed --pipeline` in a second terminal to load the demo data.

Steps 1 and 2 need the internet, and so does the very first `pnpm dev`: it downloads the Firestore emulator (a database that runs on your computer) once. After that everything works with the network off.

`pnpm dev` starts:

| What | Address |
|---|---|
| Admin Portal | http://localhost:5173 |
| Participant Portal | http://localhost:5174 |
| API server | http://localhost:3000 |
| Local login and database (Firebase emulators) | ports 9099 and 8080 |

All of them accept connections from this computer only.

### Signing in

- **Staff:** `organizer1@hackos.test` with the password `hackos-dev-123`. `pnpm seed` prints every staff account and the volunteer scanner PINs.
- **Participants:** any 10-digit phone number. No SMS is sent; the next screen shows the code. A seeded number such as `9820000000` opens an existing participant.

### Where data is kept

| Folder | What is in it |
|---|---|
| `firebase/emulator-data/` | Database and logins, saved when you stop `pnpm dev` with Ctrl+C |
| `apps/server/data/` | Uploaded files, and `keys.json` with this computer's own signing and encryption keys (made on first start) |

Git ignores both. To start again from nothing, stop `pnpm dev` and delete **both** folders: the keys can only read the database they were made with.

## Commands

| Command | What it does |
|---|---|
| `pnpm dev` | Emulators + server + both apps |
| `pnpm emulators` | Emulators only |
| `pnpm test` | Unit tests |
| `pnpm test:e2e` | Browser tests of the admin portal (needs `pnpm dev`, `pnpm seed --pipeline` and `pnpm simulate enroll` first; one-time `npx playwright install chromium`) |
| `pnpm test:emu` | Integration tests against the emulators (starts them itself; stop `pnpm dev` first) |
| `pnpm seed [--pipeline]` | Wipe the emulators and load demo data (`--pipeline` also runs duplicates, eligibility and allotment) |
| `pnpm simulate enroll\|respond\|list` | Fake participant devices for testing the scanner |
| `pnpm superadmin <email> [password]` | Make an account the super admin (`pnpm seed` already makes `superadmin@hackos.test`) |
| `pnpm typecheck` | TypeScript check in every package |
| `pnpm lint` / `pnpm format` | ESLint / Prettier |

## Rules

- Keep it offline: no API keys, no `.env` files, no calls to other computers. Addresses and settings are in `packages/shared/src/local.ts`.
- Branches: `main` is always deployable, `dev` is for integration, features go on `feat/<owner>-<feature>` and merge through a reviewed PR.
- Don't change `packages/shared/src/crypto` without asking Divyam and Samrat: the server, scanner and participant app must match.
