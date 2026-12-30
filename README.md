# BharatSales AI

[![CI](https://github.com/rajak73/bharatsales-ai/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/rajak73/bharatsales-ai/actions/workflows/ci.yml)
[![CodeQL](https://github.com/rajak73/bharatsales-ai/actions/workflows/codeql.yml/badge.svg?branch=main)](https://github.com/rajak73/bharatsales-ai/actions/workflows/codeql.yml)
[![Live demo](https://img.shields.io/badge/Live_demo-bharatsales--ai--web.vercel.app-2563eb?logo=vercel&logoColor=white)](https://bharatsales-ai-web.vercel.app)
[![Android app](https://img.shields.io/github/v/release/rajak73/bharatsales-ai?label=Android%20APK&logo=android&logoColor=white&color=3ddc84)](https://github.com/rajak73/bharatsales-ai/releases/latest)
[![OpenSSF Scorecard](https://api.securityscorecards.dev/projects/github.com/rajak73/bharatsales-ai/badge)](https://securityscorecards.dev/viewer/?uri=github.com/rajak73/bharatsales-ai)

<p align="center">
  <a href="https://bharatsales-ai-web.vercel.app"><img src="docs/screenshots/landing.png" alt="BharatSales AI landing page with the admin dashboard: sales value chart, recent orders and orders by status" width="100%"/></a>
</p>

**Field sales automation and distributor management SaaS for Indian businesses.**

BharatSales AI lets a company plan its field reps' beats, verify visits with GPS, book orders (pricing, schemes, GST, credit checks, approvals), run distributor inventory, dispatch and returns, record collections, and see it all on dashboards and a live map. It is multi-tenant, with five roles (Super Admin, Organization Admin, Sales Manager, Sales Representative, Distributor) and a sales hierarchy that limits managers to their own team.

It has three clients and one backend:

- a **web dashboard** for admins, managers, finance and distributors
- an **Android app** for field reps and distributors, which keeps working offline
- a **field PWA**: an installable web app for reps that also works offline

All three talk to a single **Node.js + Express REST API** backed by **MongoDB**.

---

## Tech stack

| Layer | Technology |
|-------|-----------|
| Backend API (`server`) | **Node.js 22 + Express 5** + TypeScript, Mongoose 9, Zod validation, JWT auth, node-cron |
| Database | **MongoDB** as a replica set, because orders, dispatch, collections and sync use transactions. Uploaded photos are stored in **GridFS**. |
| Web dashboard (`client`) | **React 19 + Vite**, react-router 7, Tailwind CSS, Recharts, Leaflet, shared components from `packages/ui` |
| Android app (`apps/mobile`) | **Expo** (React Native), expo-router, SQLite offline queue, EAS Build |
| Field PWA (`apps/field-pwa`) | React 19 + Vite, service worker (vite-plugin-pwa), Dexie (IndexedDB) offline queue |
| Shared packages | `api-client` (axios HTTP client), `permissions` (RBAC matrix), `shared-types`, `ui` (design system) |
| Tooling | pnpm 9 workspaces, Turborepo, Jest + Supertest + mongodb-memory-server, Playwright, GitHub Actions |
| Hosting | Render (API, `render.yaml`), Vercel (web, `client/vercel.json`), MongoDB Atlas |

## Architecture

```mermaid
flowchart LR
    subgraph Clients
        W["Web dashboard<br/>React + Vite<br/>(Vercel)"]
        P["Field PWA<br/>React + Vite<br/>(IndexedDB queue)"]
        A["Android APK<br/>Expo<br/>(SQLite queue)"]
    end
    C["packages/api-client<br/>HTTPS + Bearer JWT"]
    API["Express API<br/>Node.js + TypeScript<br/>(Render)"]
    subgraph Atlas["MongoDB Atlas (replica set)"]
        DB[("Collections<br/>orders, users, visits, ...")]
        GFS[("GridFS bucket 'uploads'<br/>visit photos, selfies")]
    end
    W --> C
    P --> C
    A --> C
    C --> API
    API -->|Mongoose| DB
    API -->|STORAGE_DRIVER=gridfs| GFS
    API -.->|optional| BREVO["Brevo<br/>email / SMS / WhatsApp"]
```

Request path inside the API: `helmet` → `compression` → `cors` (allow-list) → JSON body (2 MB) → `sanitizeInput` (NoSQL-injection guard) → global rate limit → domain router (`authenticate` → `requirePermission` → `audit` → Zod `validateBody` → service) → central error handler. Details: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

---

## Monorepo layout

```
bharatsales-ai/
├── server/             # Node.js + Express REST API (port 6002)
│   └── src/
│       ├── main.ts        # boot: env validation, Mongo connect, listen, cron
│       ├── env.ts         # Zod validation of process.env
│       ├── app.ts         # Express app: middleware + router mounting
│       ├── container.ts   # builds models and services (explicit wiring)
│       ├── scheduler.ts   # node-cron jobs (Asia/Kolkata)
│       ├── core/          # auth/RBAC, validation, sanitize, rate limits, errors, audit
│       ├── <domain>/      # <domain>.routes.ts + <domain>.service.ts (+ *.spec.ts)
│       ├── uploads/       # photo upload, GridFS / local storage providers
│       ├── schemas/       # Mongoose schemas
│       └── seed*.ts       # seed scripts
├── client/             # React + Vite dashboard (port 6003), see client/UI_GUIDE.md
├── apps/
│   ├── mobile/         # Expo app for reps and distributors (Android APK)
│   └── field-pwa/      # React + Vite offline-first PWA for reps (port 6001)
├── packages/
│   ├── api-client/     # HTTP client + services used by web, PWA and mobile
│   ├── permissions/    # RBAC matrix (roles x resources x actions)
│   ├── shared-types/   # shared TypeScript types
│   ├── ui/             # design system: React + Tailwind components and tokens
│   └── business-rules/, validation/, config/, i18n/   # not imported by any app yet
├── e2e/                # Playwright end-to-end tests
├── infra/              # self-hosting: docker (mongo init), aws (compose + nginx)
├── scripts/            # run_baseline.sh: lint, type-check, build, then Jest and Playwright 3x each
├── docs/               # architecture, API, rules, deployment, security, runbook
├── .github/            # CI, CodeQL, Dependabot
├── docker-compose.yml  # local stack: MongoDB replica set + API + web
└── render.yaml         # Render Blueprint for the API
```

---

## Quick start (local)

[![Open in GitHub Codespaces](https://github.com/codespaces/badge.svg)](https://codespaces.new/rajak73/bharatsales-ai?quickstart=1)

The quickest start is the dev container. Open the repo in GitHub Codespaces (button above), or in VS Code with **Dev Containers: Reopen in Container**. It has Node 22, pnpm and a MongoDB replica set. It installs the dependencies, writes the env files with a fresh `JWT_SECRET` and builds the shared packages. Then run steps 5 and 6 below.

The web apps call the API at `localhost:6002`, so in Codespaces open them from VS Code (desktop), which forwards the ports to `localhost`. A browser-only Codespace can run the API and its tests, but its pages can't reach the API yet.

To set it up on your own machine instead:

**Prerequisites:** Node.js 22 (`.node-version` pins 22.23.1), pnpm 9 (`corepack enable` picks up `pnpm@9.15.9` from `package.json`), and Docker for a local MongoDB. MongoDB Atlas works too.

```bash
# 1. Install dependencies
pnpm install

# 2. Environment files (placeholders; edit JWT_SECRET at least)
cp server/.env.example server/.env          # read by the API at startup (dotenv)
cp client/.env.example client/.env.local    # VITE_API_URL=http://localhost:6002
cp apps/field-pwa/.env.example apps/field-pwa/.env.local
cp apps/mobile/.env.example apps/mobile/.env    # EXPO_PUBLIC_API_URL (use your LAN IP on a phone)

# 3. Start MongoDB as a single-member replica set (rs0 is initiated automatically)
docker compose up -d mongo

# 4. Build the shared packages once (permissions, shared-types, api-client)
pnpm --filter "@bharatsales/server..." --filter "@bharatsales/api-client" build

# 5. Seed demo data. LOCAL ONLY: this deletes the data in the target database.
#    The seed scripts do not read server/.env; without MONGODB_URI they use
#    mongodb://localhost:27017/bharatsales?directConnection=true. The compose
#    replica set advertises its member as mongo:27017, a name only the compose
#    network resolves, so host-side tools connect to it directly.
pnpm --filter @bharatsales/server seed

# 6. Run everything (API, web, field PWA and the Expo dev server)
pnpm dev
#   or one at a time:
pnpm --filter @bharatsales/server dev         # http://localhost:6002
pnpm --filter @bharatsales/client dev         # http://localhost:6003
pnpm --filter @bharatsales/field-pwa dev   # http://localhost:6001
pnpm --filter @bharatsales/mobile dev      # Expo (scan the QR code with Expo Go / a dev build)
```

| Service | URL |
|---------|-----|
| Web dashboard | http://localhost:6003 |
| API | http://localhost:6002 |
| API health (pings MongoDB) | http://localhost:6002/health |
| Field PWA | http://localhost:6001 |

To run MongoDB, the API and the web build all in Docker, use `docker compose up --build`. The compose file runs the API with `NODE_ENV=production`, so first put a `JWT_SECRET` of at least 32 characters in a root `.env` (see `.env.example`), or the API refuses to start.

### Demo accounts (LOCAL SEED ONLY, never production)

`pnpm --filter @bharatsales/server seed` deletes the data in the target database and creates demo organisations with one user per role. All of them share the password `password123`, which the script prints at the end.

| Email | Role (as seeded) |
|-------|------|
| `superadmin@bharatsales.com` | Super Admin (platform operator) |
| `admin@bharatfoods.com` | Organization Admin |
| `nsm@`, `zsm@`, `rm@`, `asm@bharatfoods.com` | Sales Manager (at different hierarchy levels) |
| `rep@bharatfoods.com` | Sales Representative |
| `finance@`, `audit@bharatfoods.com` | Organization Admin (named for finance / audit, no separate role) |
| `owner@saketdist.com`, `staff@saketdist.com` | Distributor (linked to Saket Distributors, which serves the seeded outlet) |
| `admin@rajpharma.com` | Organization Admin of a second tenant (for isolation tests) |

Bharat Foods is seeded with an order approval threshold of ₹10,000 and a discount authority of 10% (Settings → Orders & approvals), so larger orders and discounts go to Approvals.

**These accounts are for local development and tests only. They must never exist on a shared or production database.** The seed runs only against a database on this machine (`localhost`, `127.0.0.1`, `::1`) or a single-label docker host such as `mongo`. It refuses any other `MONGODB_URI`, including every `mongodb+srv://` (Atlas) URI, unless `SEED_ALLOW_REMOTE=true` is set. With `NODE_ENV=production` it also refuses unless `ALLOW_PROD_SEED=true` is set. Never set either override for a production cluster. Create production admins with `seed:platform-admin` and a strong password (see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#6-create-the-first-platform-admin)). If a demo account ever reaches production, delete it or change its password straight away.

---

## Tests and checks

```bash
pnpm type-check        # all workspaces (Turborepo)
pnpm lint
pnpm test              # API Jest + Supertest specs, web Vitest (session, role guard, routes), mobile Jest (sync queue / retry policy)
pnpm build

pnpm --filter @bharatsales/server test   # API only (jest --runInBand)
pnpm --filter @bharatsales/client test   # web dashboard only (Vitest + jsdom)
npx playwright test                   # E2E: starts API, web and PWA dev servers (needs seeded MongoDB)
```

The API specs need no running database. Jest's `globalSetup` (`server/src/test/global-setup.ts`) starts an in-memory single-member **replica set with mongodb-memory-server**, so transactions work. If `MONGODB_URI` is already set in the environment, that server is used instead, as CI does. The first run downloads a `mongod` binary.

CI (`.github/workflows/ci.yml`) runs on every push and pull request to `main`. It starts a MongoDB 7 replica set, checks that the mobile app's native modules match the Expo SDK (`expo install --check`, since the APK itself is built on EAS), then runs type-check, lint, the seed script (as a smoke test), tests and build for every workspace, plus a separate Vite build of `client`. CodeQL (`security-extended`) and Dependabot are configured in `.github/`.

---

## Deployment (summary)

| Part | Where | Config |
|------|-------|--------|
| API | Render web service `bharatsales-ai` (https://bharatsales-ai.onrender.com) | `render.yaml` Blueprint |
| Web dashboard | Vercel, Root Directory `client`, framework Vite | `client/vercel.json` |
| Field PWA (optional) | Vercel, Root Directory `apps/field-pwa` | `apps/field-pwa/vercel.json` |
| Database + photos | MongoDB Atlas (replica set, GridFS) | `MONGODB_URI` |
| Android app | EAS Build → APK attached to a GitHub release | `apps/mobile/eas.json`, `app.json` |

Production environment on Render: `MONGODB_URI`, `JWT_SECRET` (at least 32 characters, or the API will not start), `CORS_ORIGINS` (the Vercel URL), `FRONTEND_URL`, `STORAGE_DRIVER=gridfs`, `TRUST_PROXY=1` and `TZ=Asia/Kolkata`. If you run more than one API instance, set `SCHEDULER_ENABLED=false` on all but one so the cron jobs run once. On Vercel: `VITE_API_URL=https://bharatsales-ai.onrender.com` (the API root, no `/api/v1`).

The APKs already installed call the live API, so API routes and response shapes must stay backward compatible.

The full step-by-step guide (Atlas, Render, Vercel, Android and a post-deploy checklist) is in **[docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)**. Day-2 operations are in [docs/RUNBOOK.md](docs/RUNBOOK.md).

---

## Android app

**Download:** [BharatSales-AI-v1.0.6.apk](https://github.com/rajak73/bharatsales-ai/releases/download/v1.0.6-android/BharatSales-AI-v1.0.6.apk) (version 1.0.6, build 7). Open the link on an Android phone and allow "Install unknown apps" when prompted. The APK talks to the production API at `https://bharatsales-ai.onrender.com`.

The code in `apps/mobile/app.json` is at `versionCode` 7, matching the published build. Before the next distributed build, bump it to the next unused build number.

**Build a new APK** with [EAS](https://docs.expo.dev/build/introduction/) (you need an Expo account with access to the project in `app.json` → `extra.eas.projectId`):

```bash
cd apps/mobile
# 1. Bump android.versionCode (and "version" if user-visible) in app.json.
#    eas.json uses appVersionSource "local", so EAS does not bump it for the preview profile.
npx eas-cli login
npx eas-cli build -p android --profile preview   # buildType "apk", EXPO_PUBLIC_API_URL from eas.json
# 2. Copy the EAS artifact URL from the build page.
```

To publish the APK, open the **Release Android APK** workflow on the repository's Actions tab and choose **Run workflow**. Enter the EAS artifact URL, the user-visible version, and the Android `versionCode` as the three workflow inputs. The workflow checks the signing key, package, version, and build number before creating the release.

Before building, EAS runs the `eas-build-post-install` script, which builds `shared-types`, `permissions` and `api-client`. Details: [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#5-android-apk-eas).

---

## Security

The main controls are:

- bcrypt password hashing
- 15-minute HS256 access tokens, with rotating refresh tokens stored as hashes
- account lockout
- RBAC from `packages/permissions`, with tenant isolation taken from the verified JWT
- Zod validation that strips unknown keys
- a NoSQL operator-injection guard
- rate limits on the auth endpoints plus a global limit
- audit logs with secrets redacted
- a CORS allow-list that fails closed in production
- content-sniffed image uploads

Secrets come only from environment variables and are validated at boot. See **[docs/SECURITY.md](docs/SECURITY.md)**.

A MongoDB connection string was once committed to this repository's git history. That database user's password must be rotated. Never commit connection strings or other secrets. `.env` files are git-ignored.

---

## Documentation

- [Architecture](docs/ARCHITECTURE.md) · [API contract](docs/API_CONTRACT.md) · [ERD](docs/ERD.md)
- [Business rules](docs/BUSINESS_RULES.md) · [Permission matrix](docs/PERMISSION_MATRIX.md)
- [Offline sync](docs/OFFLINE_SYNC.md) · [Security](docs/SECURITY.md)
- [Deployment](docs/DEPLOYMENT.md) · [Runbook](docs/RUNBOOK.md) · [Known limitations](docs/KNOWN_LIMITATIONS.md)
- [UI guide (design system)](client/UI_GUIDE.md) · [Changelog](CHANGELOG.md)
- Older reports and audits: [docs/archive/](docs/archive/)

## Contributing

Pull requests are welcome. Issues labelled [good first issue](https://github.com/rajak73/bharatsales-ai/issues?q=is%3Aissue+is%3Aopen+label%3A%22good+first+issue%22) touch a few files and
say where to start and how to test; [help wanted](https://github.com/rajak73/bharatsales-ai/issues?q=is%3Aissue+is%3Aopen+label%3A%22help+wanted%22) issues are bigger and come with a
suggested approach. Comment on one to claim it, then follow [CONTRIBUTING.md](CONTRIBUTING.md). Found a bug or have an idea? Open an issue.

## License

[MIT](LICENSE)
