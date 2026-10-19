# SkyScore

SkyScore is a credit scoring and loan management platform for smallholder farmers in Nigeria. It reads a field's Sentinel-1 and Sentinel-2 satellite history to confirm that the land exists and has been farmed, scores the applicant, finances farm inputs through agro-dealer vouchers, and monitors the crop from space through the season.

Developed by Team Tensor Labs for InnovateX 2026, Track A: Credit Solutions for Youths.

## Features

- **Borrowing through collectives.** Farmers don't borrow alone. A registered cooperative, farmers' association or aggregator company, verified by a loan officer from its certificate, applies for its members and is the borrower of record. One member's arrears hold back every member's next loan until the collective clears them, and the collective can pay on a member's behalf.
- **Proof of the land.** Each field carries its land document (from a Certificate of Occupancy to a village head's allocation or a lease), the collective's attestation and a boundary witness, checked by a loan officer before any loan opens. A boundary that takes in someone else's registered field is refused and flagged.
- **Field verification.** Every usable Sentinel-2 photo and Sentinel-1 radar pass of a field since 2018 is read, and each rainy season is classified as cultivated, uncertain or not cultivated.
- **Credit scoring.** A score from 0 to 100 built from six weighted factors, with a risk band (A to E), a recommendation and a written reason for each factor.
- **Ghost-farm detection.** Land with no farming history is capped at a score of 15 and declined.
- **Review gates.** Thin farming records, disagreeing land-cover maps and unverified BVNs are referred to a loan officer.
- **Input financing.** Offers are sized from the crop's input package, the field area and the risk band, and capped by a limit that rises with each loan repaid on time.
- **Real farming patterns.** The crop is chosen each season, so fields can be rotated, and a cereal can carry a legume between its rows (maize with cowpea, sorghum with groundnut). The loan adds the legume's seed, and the harvest value counts both crops.
- **Harvest-time prices.** The harvest is valued at the price in the month the farmer sells to repay, from a monthly price index per crop, not at the yearly average. Repayment may take at most half of that value, so offers shrink when prices fall.
- **Vouchers instead of cash.** No cash reaches the farmer or the collective. Inputs are released in two tranches as single-use vouchers redeemed at registered agro-dealers, whom the bank pays. The second tranche is released only after the satellites confirm that the crop has emerged.
- **Bank settlement.** Each redemption becomes a payment instruction to the dealer's bank account. Bank staff settle instructions with the bank's transaction reference, singly or from a CSV export.
- **Daily monitoring.** A scheduled job checks every open loan from space each morning: emergence, crop stress, flooding (with a parametric insurance claim) and harvest, then marks overdue loans and expires uncollected vouchers.
- **Repayment tracking.** Farmers pay into the bank's collection account quoting their loan reference. Officers record each payment against the bank's reference.
- **Consent with a second pair of eyes.** Farmers consent with a code sent by SMS, or on the signed paper form, which a field agent captures and a loan officer confirms. Whoever captures a form can't also confirm it.
- **Returning farmers.** Farmers whose loans close appear on next season's list with the limit they've earned.
- **Gender and youth lens.** The console compares women and men on approval, loan size, loan per hectare and repayment, and shows youth reach. Gender and age are never part of the score.
- **Staff accounts and roles.** Loan officers, field agents, agro-dealers and administrators sign in with their own accounts. There is no public sign-up.
- **Farmer self-service.** A USSD menu shows the loan balance, how to pay, field health and vouchers on any phone.
- **Auditability.** A double-entry ledger for every money movement, and an audit trail for every decision and change.

## Applications

| Application | Location | Users |
|---|---|---|
| Public website and field explorer | `/`, `/explore` | Public |
| Loan console | `/console` | Loan officers, field agents, administrators |
| Agro-dealer counter | `/dealer` | Agro-dealers |
| Field app (Flutter) | Android app, a separate product (see [docs/field-app.md](docs/field-app.md)) | Field agents, agro-dealers |
| REST API | `/api/v1`, reference at `/docs` | All clients |

## Architecture

```
 Field app (Flutter)    Website and console (React)    USSD gateway    Vercel Cron
          │                         │                        │               │
          └────────────── HTTPS: JSON, server-sent events ───┴───────────────┘
                                    │
                        API server (Node.js, Hono)
     ┌──────────────────┬───────────┴─────────┬─────────────────────────┐
 Credit engine     Satellite client      Supabase                  Providers
 scoring, offers,  Planetary Computer,   Postgres: loans, ledger,  SMS: Termii or Africa's Talking
 monitoring        NASA POWER            audit, cache              BVN: Dojah
                                         Auth: staff accounts
```

| Package | Path | Stack |
|---|---|---|
| Credit engine | `packages/engine` | TypeScript, pure functions |
| Satellite client | `packages/satellite` | TypeScript, Microsoft Planetary Computer, NASA POWER |
| API server | `apps/api` | Node.js 24, Hono, Postgres (`postgres`), Supabase Auth, Zod, OpenAPI 3.1 |
| Web application | `apps/web` | React 19, Vite, TanStack Query, Leaflet, d3, `@supabase/supabase-js` |
| Field app | `apps/field` | Flutter 3.47 |
| Database schema | `supabase/migrations` | SQL migrations |
| Tooling | `scripts` | Field analysis tools, icons, Vercel build |

See [docs/architecture.md](docs/architecture.md) for the request flow, data model and security model.

## Getting started

### Prerequisites

- Node.js 22.13 or later (developed on Node.js 24)
- A Supabase project with the migrations in `supabase/migrations` applied (see [docs/deployment.md](docs/deployment.md#supabase))
- Flutter 3.47 and the Android SDK, only to build the field app

### Set up

```bash
npm install
```

Copy `.env.example` to `.env` and fill in at least `DATABASE_URL`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `CRON_SECRET` and `SKYSCORE_BVN_PEPPER`. Each setting is described in the file.

Create the first administrator. The command prints a one-time password, which must be changed at first sign-in:

```bash
npm run staff:add -- --email you@example.com --name "Your Name" --role admin
```

Further staff accounts are created from the console's **Staff** page.

### Run

```bash
npm start
```

The server builds the website and starts on http://localhost:8080. The console output lists the network addresses that phones on the same network can use.

| Address | Page |
|---|---|
| http://localhost:8080 | Public website |
| http://localhost:8080/explore | Field explorer: draw any field in Nigeria and read its history |
| http://localhost:8080/console | Loan console |
| http://localhost:8080/dealer | Agro-dealer counter |
| http://localhost:8080/docs | API reference |

## Configuration

Settings are read from environment variables or from `.env` in the repository root.

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | Supabase Postgres connection string (transaction pooler, port 6543) |
| `SUPABASE_URL` | Yes | Supabase project URL |
| `SUPABASE_SECRET_KEY` | Yes | Supabase secret key, used to manage staff accounts |
| `CRON_SECRET` | Yes | Bearer token for the daily monitoring job |
| `SKYSCORE_BVN_PEPPER` | Yes | Secret mixed into stored BVN hashes. Set once and never change it |
| `SMS_PROVIDER` | For SMS | `termii` or `africastalking`, with that provider's keys |
| `DOJAH_APP_ID`, `DOJAH_SECRET_KEY` | For BVN checks | Dojah credentials |
| `COLLECTION_ACCOUNT_NO`, `COLLECTION_ACCOUNT_NAME` | Recommended | The account farmers repay into, shown on USSD and SMS |
| `SKYSCORE_USSD_SECRET` | Recommended | Shared secret required on the USSD callback |

The full list is in [docs/deployment.md](docs/deployment.md#environment-variables). Without SMS or BVN keys, the features that need them return a clear "not configured" message and nothing is faked.

## Development

| Command | Description |
|---|---|
| `npm run dev` | API with automatic restart, and the website with hot reload on http://localhost:5173 |
| `npm test` | Engine and API tests |
| `npm run typecheck` | Type-check every TypeScript workspace |
| `npm run staff:add` | Create a staff account from the command line |
| `npm run calibrate` | Re-score every stored field analysis under the live credit policy |
| `npm run build:apk -- <server URL>` | Build the Android field app for that server |
| `npm run build:vercel` | Build the Vercel output locally |

The API tests run on an in-process Postgres (PGlite) with the same migrations, so they need neither Supabase nor network access. See [docs/development.md](docs/development.md).

## Deployment

The repository deploys to Vercel: import it as a project with the **Other** preset, add the environment variables above, and deploy. `vercel.json` runs [`scripts/build-vercel.mjs`](scripts/build-vercel.mjs), which publishes the website on the CDN, the API as one Node.js function and the daily monitoring job as a Vercel Cron. Every instance shares the one Supabase database. Details are in [docs/deployment.md](docs/deployment.md).

## Field app

```bash
cd apps/field
```

```bash
flutter run
```

Building, configuring and installing the app is covered in [docs/field-app.md](docs/field-app.md).

## Documentation

| Document | Contents |
|---|---|
| [Architecture](docs/architecture.md) | Components, request flow, data model, external services, security |
| [Satellite analysis](docs/satellite-analysis.md) | Data sources, scene selection, season model, cultivation evidence |
| [Credit model](docs/credit-model.md) | Score factors, bands, ghost-farm rule, review gates, offer sizing, policy |
| [Lending and monitoring](docs/lending-and-monitoring.md) | Applications, loan states, vouchers, monitoring rules, repayment, USSD, ledger |
| [Operations](docs/operations.md) | Staff accounts, the daily run, settlement, repayments, SMS and BVN, policy changes |
| [Product decisions](docs/product-decisions.md) | The questions a bank, regulator or farmer would ask, and what the product does about each |
| [Policy and regulation](docs/policy-and-regulation.md) | Nigerian agricultural lending rules and recent changes, with sources, and how SkyScore meets them |
| [API reference](docs/api.md) | Authentication, endpoints, streaming, errors |
| [Deployment](docs/deployment.md) | Supabase, environment variables, providers, Vercel |
| [Field app](docs/field-app.md) | Running, configuring, building and installing the mobile app |
| [Development](docs/development.md) | Repository layout, commands, tests, migrations, conventions |
| [Walkthrough](docs/walkthrough.md) | A suggested order for presenting the system |

## Data sources and attribution

- Contains modified Copernicus Sentinel data (2018 to 2026), accessed through the Microsoft Planetary Computer.
- ESA WorldCover 2021 (CC BY 4.0).
- Impact Observatory, Microsoft and Esri annual land use and land cover (CC BY 4.0).
- Rainfall from the NASA POWER project.
- Basemap imagery © Esri, Maxar, Earthstar Geographics.
- Geist and Geist Mono fonts, SIL Open Font License (`apps/field/assets/fonts/OFL.txt`).

## Limitations

- Satellites show that a field is farmed, not who farms it. Who farms it rests on the land document, the collective's attestation and the boundary witness, checked by an officer. SkyScore can't yet query state land registries or the National Cooperative Smart Registry; see [docs/policy-and-regulation.md](docs/policy-and-regulation.md#next-steps).
- Green-up shows vegetation, and a weedy field can look green. The tranche 2 check is backed by the dealer's hand-over record and agent visits.
- The default thresholds are calibrated on 37 real fields. They should be recalibrated on repayment data once loans have run for a season.
- SkyScore does not move money itself. It produces payment instructions and records repayments that bank staff confirm against the bank's own systems.

## Team

Team Tensor Labs: Helen Oyiza Ozipius (lead and pitch), Wali Medugu (engineering), Joan Ginikachi Azike (research), Timothy Ojo Adetunji (engineering).
