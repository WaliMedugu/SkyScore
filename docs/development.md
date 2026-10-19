# Development

## Repository layout

```
skyscore/
├── packages/
│   ├── engine/         Credit engine: seasons, score, offer, monitoring, loan states, ledger, policy
│   └── satellite/      Planetary Computer and NASA POWER clients, field bundles, HTTP cache
├── apps/
│   ├── api/            API server (Hono, Postgres, Supabase Auth), providers, OpenAPI, command-line tools
│   ├── web/            Website, field explorer, console, dealer counter (React, Vite)
│   └── field/          Field app (Flutter)
├── supabase/
│   └── migrations/     Database schema
├── scripts/            Field analysis tools, icons, build helpers
└── docs/               Documentation
```

The TypeScript packages are npm workspaces and are written as ES modules. In development they run directly from source with `tsx`. The website is bundled with Vite, and for serverless deployment the API is bundled with esbuild.

## Setup

Requirements: Node.js 22.13 or later (developed on Node.js 24), and a Supabase project for running the server. Flutter 3.47 is needed only for the field app.

```bash
npm install
```

Create `.env` from `.env.example` (see [deployment.md](deployment.md#environment-variables)). A separate Supabase project for development keeps test records out of the live book.

```bash
npm run dev
```

`npm run dev` starts the API with automatic restart on port 8080 and the website with hot reload on http://localhost:5173. The Vite dev server forwards `/api` requests to the API.

## Commands

| Command | Description |
|---|---|
| `npm run dev` | API with automatic restart, website with hot reload |
| `npm start` | Build the website and start the server on http://localhost:8080 |
| `npm run serve` | Start the server without rebuilding the website |
| `npm test` | Engine and API tests (Vitest) |
| `npm run typecheck` | Type-check every TypeScript workspace |
| `npm run staff:add -- …` | Create a staff account (see [deployment.md](deployment.md#first-administrator)) |
| `npm run calibrate` | Re-score every registered field under the live credit policy |
| `npm run build` | Build the website |
| `npm run build:field` | Build the field app for the web and copy it into the website |
| `npm run build:apk -- <server URL>` | Build the Android APK for that server and copy it into the website |
| `npm run build:vercel` | Build the Vercel output in `.vercel/output` |
| `npm run icons` | Regenerate the app icons |

## Tests

```bash
npm test
```

- **Engine** (`packages/engine/test`): season model, cultivation evidence, scoring and gates, offer sizing, monitoring rules, the loan state machine and ledger balance.
- **API** (`apps/api/test`): sign-in and roles, staff administration, the analysis stream, the full lending workflow on real fields from registration to repayment, consent by SMS and on paper, redemption and settlement, monitoring, repayments, USSD, policy validation, the daily run and serverless mode.

The API tests need neither Supabase nor network access. `apps/api/test/harness.ts` runs them on PGlite, an in-process Postgres, with the same migrations, and replaces the outside world with local fakes:

| Dependency | Test replacement |
|---|---|
| Supabase Auth tokens | ES256 keys generated per run; `tokenFor()` signs tokens the API accepts |
| Supabase Auth admin | An in-memory account store |
| SMS gateway | Records messages; `lastCode()` reads a consent code |
| BVN checks | Accepts any BVN, except one ending in `000`, which mismatches |
| Satellite archives | Saved bundles of three real fields in `apps/api/test/fixtures` |
| Calendar | `setToday()` pins the business date |

Run `npm run typecheck` and `npm test` before committing. Both must pass.

## Database migrations

The schema lives in `supabase/migrations` as plain SQL files, applied in file-name order.

1. Add a file named `<UTC timestamp>_<description>.sql`, for example `20261101090000_dealer_whatsapp.sql`. Never edit a migration that has already been applied; add a new one.
2. Apply it to the development project with `supabase db push`, then run the tests: the harness applies every migration to PGlite, except the security migration, which manages Supabase roles that PGlite does not have.
3. Update the row types in `apps/api/src/views.ts` when tables change.

New tables need Row Level Security enabled, with no policies, and no privileges for `anon` and `authenticated`, as in `20261019031710_security.sql`. Check **Advisors** in the Supabase dashboard after applying.

## Conventions

- Business rules live in `packages/engine` as pure functions with no I/O. The API calls the engine; the engine never imports from the API.
- Thresholds, weights, prices and limits belong in the credit policy (`packages/engine/src/policy.ts`), not in code.
- Request bodies are validated with Zod schemas in `apps/api/src/schemas.ts`. The OpenAPI document in `apps/api/src/openapi.ts` is generated from the same schemas; add new endpoints there too.
- Database access goes through `one`, `all`, `run` and `tx` in `apps/api/src/db.ts`, with `?` placeholders. Calls inside `tx` share its transaction. Work that must wait for the commit, such as sending an SMS, goes in `afterCommit`.
- Every state change is recorded with `logEvent`, which writes the audit trail.
- Money is stored and transferred as integer naira.
- Business dates come from `businessDate()` and `now()` in `apps/api/src/db.ts`, which follow the calendar in Africa/Lagos and can be pinned in tests. Do not call `new Date()` for business logic.
- A provider without credentials fails with HTTP 503 and a plain message; nothing is simulated in the product.
- User-facing messages are short, plain sentences that say what happened and what to do next.

## Adding a crop

1. Add the key to `CropKey` in `packages/engine/src/types.ts`.
2. Add the crop to `DEFAULT_POLICY.crops` in `packages/engine/src/policy.ts`: label, Hausa name, planting month, days to maturity, typical yield and price, expected peak NDVI and peak week, and the input package with tranche assignments.
3. Run `npm test` and `npm run typecheck`.

The website and the field app read the crop list and packages from `GET /api/v1/meta`, so they need no changes.

## Command-line tools

| Command | Purpose |
|---|---|
| `npm run analyze -w @skyscore/scripts -- <lng> <lat> [sideMetres] [fromYear]` | Analyse a square field around a point and print every season and the score |
| `npm run probe -w @skyscore/scripts -- <lng> <lat> [sideMetres] [year]` | Print every photo and radar pass of one field for one season |
| `npm run calibrate` | Re-score every registered field under the live policy, as stored in the database |

The scripts cache archive responses in `data/cache`, so repeated runs are fast and only fetch new data.

## User interface

The website and the field app share one visual system.

| Token | Value |
|---|---|
| Navy | `#023448` |
| Deep blue | `#005B82` |
| Sky blue | `#0082BB` |
| Lime | `#BED600` |
| Greys | `#F7F7F7`, `#ECECEC`, `#D8D8D8`, `#4E4E4E` |
| Status | healthy: lime; watch: `#F5B400`; stress: `#E4572E`; flood: sky blue; no data: `#9AA5AB` |

- Type: Geist for text and headings; Geist Mono in capitals for labels, buttons and metadata. Both are bundled under the SIL Open Font License.
- The web tokens are defined in `apps/web/src/styles.css` and the Flutter theme in `apps/field/lib/theme.dart`. The website supports light and dark themes.

## Git

- Line endings are normalised to LF (`.gitattributes`); the Vercel build runs on Linux.
- Do not commit `.env`; it holds the database password and keys. `data/` holds local caches and is ignored.
- The web build of the field app (`apps/web/public/field`) is committed, because the Vercel build has no Flutter toolchain. Rebuild and commit it when the app changes.
- The APK (`apps/web/public/skyscore-field.apk`, about 50 MB) is not committed. It is built for one server address with `npm run build:apk -- <URL>` before deploying with the Vercel CLI (`npm run build:vercel`, then `vercel deploy --prebuilt --prod`).
