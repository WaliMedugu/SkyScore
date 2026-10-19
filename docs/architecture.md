# Architecture

## Overview

SkyScore is a TypeScript monorepo with a Flutter mobile client. A Node.js API serves the REST endpoints and the website. The field app is a separate Android app that uses the same API. All state lives in one Supabase project: Postgres holds the data and Supabase Auth holds the staff accounts. Satellite data is read on demand from public archives and cached in the database, so every server instance shares it.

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

## Components

| Package | Path | Responsibility |
|---|---|---|
| `@skyscore/engine` | `packages/engine` | Season model, cultivation evidence, credit score, offer sizing, in-season monitoring, loan state machine, ledger entries and the default credit policy. Pure functions with no I/O. |
| `@skyscore/satellite` | `packages/satellite` | Clients for the Microsoft Planetary Computer (STAC search and titiler statistics) and NASA POWER. Builds the data bundle for one field, with retries, a concurrency limit and a pluggable response cache. |
| `@skyscore/api` | `apps/api` | HTTP server built on Hono: authentication, farmers and fields, analysis jobs, applications, loans, vouchers, settlement, monitoring, USSD, staff administration, portfolio views and the OpenAPI document. Also serves the web build. |
| `@skyscore/web` | `apps/web` | React 19 single-page application built with Vite: public site, field explorer, loan console and agro-dealer counter. |
| `skyscore_field` | `apps/field` | Android app for field agents and agro-dealers, built and installed separately from the website. |
| `@skyscore/scripts` | `scripts` | Command-line field analysis tools, app icons and the Vercel build. |
| Schema | `supabase/migrations` | SQL migrations for the Supabase database. |

## Request flow

1. A field agent registers a farmer into their collective (a cooperative, farmers' association or aggregator company, verified by a loan officer from its certificate), with consent for the BVN check and data use, and maps the field boundary by walking it with GPS or by tapping its corners on satellite imagery. The boundary is measured against every registered field nearby. The agent records the field's land evidence, which an officer checks.
2. The collective applies for its member. Creating an application starts an analysis. The satellite client collects the field's optical, radar, land-cover and rainfall data; the engine classifies each season, then computes the score and the offer. The agent's app follows the analysis live over one streamed request.
3. The application is approved, declined or sent to a loan officer for review.
4. Once the collective is verified and has no members in arrears, and the field's land evidence is checked, the farmer accepts the offer with a one-time code sent by SMS, or by signing a paper consent form that an officer records. The loan opens with a tranche 1 voucher; the tranche 2 voucher is created on hold.
5. An agro-dealer redeems the voucher by scanning it. The loan is drawn, the ledger records what the bank owes the dealer, and a payment instruction to the dealer's bank account joins the settlement queue.
6. Bank staff pay the dealer from the bank's own systems and mark the instruction settled with the bank's transaction reference.
7. Each morning the daily run checks every open loan from space. Confirmed emergence releases tranche 2. Stress, flooding and harvest raise alerts and SMS messages; a flood also files a parametric insurance claim.
8. The farmer pays into the bank's collection account, quoting the loan's payment reference. An officer records the payment with the bank's reference, and the loan closes when the balance reaches zero.

Details are in [credit-model.md](credit-model.md), [lending-and-monitoring.md](lending-and-monitoring.md) and [operations.md](operations.md).

## Analysis jobs

An analysis runs as a job inside the request that started it. Each job records an ordered list of events (`progress`, `observation`, `partial`, `done`, `error`). Clients follow a job in one of two ways:

- **One streamed request.** `POST /api/v1/analyses/stream` (public explorer) and `POST /api/v1/applications/stream` (field app) run the analysis and stream its events in the same response, ending with a `result` or `application` event. Nothing depends on a later request reaching the same server instance, so this works on serverless hosting.
- **Job and event stream.** `POST /api/v1/analyses` returns a job ID; `GET /api/v1/jobs/{id}` and `GET /api/v1/jobs/{id}/events` follow it. This needs the job to stay on one long-running server.

Finished analyses are stored in the `analyses` table. A field analysed within the last seven days is answered from the stored result instead of the archives.

## Data model

The schema is in `supabase/migrations`. Money is stored as integer naira (`bigint`), business dates as `date` and event times as `timestamptz`.

| Table | Contents |
|---|---|
| `profiles` | Staff accounts: name, role (`officer`, `agent`, `dealer`, `admin`), dealer link, status. The ID is the Supabase Auth user ID |
| `collectives` | Cooperatives, farmers' associations and aggregator companies: registration, executives, bank account, status |
| `farmers` | Identity, consent, BVN status (a keyed hash and the last four digits, never the BVN), collective and role, SMS preference, USSD PIN hash |
| `farms` | Field boundaries, area, crop and how the boundary was mapped |
| `land_records` | Each field's land evidence: document, holder and consent, the collective's attestation, boundary witness, who recorded and who checked it |
| `analyses` | Stored satellite analyses, with every reading in a `bundle` |
| `applications` | The collective that applied, score, band, offer, assessment, decision and the hashed consent code |
| `loans` | The collective (borrower of record), terms, state, planting and due dates, payment reference and latest field health |
| `vouchers` | Tranche vouchers and their status |
| `journal` | Double-entry ledger; each entry's postings balance |
| `payouts` | Payment instructions for the bank: dealer payments and insurance claims, with the bank reference once settled |
| `repayments` | Money received from farmers, with the bank's reference |
| `dealers` | Registered agro-dealers and their bank details |
| `alerts` | Monitoring alerts and farmer callback requests |
| `events` | Audit trail |
| `sms` | Outgoing messages with provider and delivery status; one-time codes are masked |
| `ussd_sessions` | USSD session state |
| `settings`, `policy_versions` | The live credit policy and every earlier version |
| `http_cache` | Satellite archive responses and rendered image frames |

Row Level Security is enabled on every table with no policies, and the `anon` and `authenticated` roles have no table privileges. Clients never query the database directly; only the API reads and writes data, with server credentials.

## Runtime

| Mode | Process model |
|---|---|
| Server (`npm start`) | One long-running Node.js process on port 8080 |
| Serverless (Vercel) | Static files on the CDN; the API as one Node.js function in `lhr1`; the daily run as a Vercel Cron |

Both modes use the same Supabase database through its transaction pooler, so every instance and every device sees the same data. In serverless mode no work continues after a response is sent: creating an application waits for its analysis inside the request, and registering a field does not start an analysis in advance.

Business dates follow the calendar in Africa/Lagos.

## External services

| Service | Purpose | Integration |
|---|---|---|
| Supabase Postgres | All application data | `apps/api/src/db.ts` |
| Supabase Auth | Staff sign-in, password changes and resets | `apps/api/src/auth.ts`, `apps/api/src/staff.ts`, web and field app clients |
| Microsoft Planetary Computer | Sentinel-2 L2A, Sentinel-1 RTC, ESA WorldCover, Impact Observatory land cover | `packages/satellite/src/pc.ts` |
| NASA POWER | Monthly rainfall | `packages/satellite/src/power.ts` |
| Esri World Imagery | Basemap tiles in the web and mobile clients | Loaded by the clients |
| Termii or Africa's Talking | SMS: consent codes, vouchers, alerts, receipts | `apps/api/src/providers/sms.ts` |
| Dojah | BVN lookup and name match | `apps/api/src/providers/bvn.ts` |
| Africa's Talking USSD | Farmer self-service | `POST /api/v1/ussd` |
| The bank | Pays dealers and receives repayments | Settlement queue and CSV export; repayments recorded with the bank's reference |

A provider without keys is reported as not configured (HTTP 503) instead of being simulated.

## Security

- Staff sign in to Supabase Auth with an email address and password. Accounts are created by an administrator; there is no public sign-up. A new account gets a one-time password that must be changed at first sign-in.
- The API verifies each access token against the project's published signing keys (ES256, JWKS), then loads the staff profile. Deactivated accounts are refused and also banned in Supabase Auth.
- Every route outside the public group checks the caller's role. Administrators pass every role check.
- BVNs are never stored. The API keeps an HMAC-SHA256 of the BVN, keyed with `SKYSCORE_BVN_PEPPER`, to stop duplicate registrations, and the last four digits for display.
- Accepting a loan by SMS needs a six-digit code that is valid for ten minutes. The code is stored hashed and masked in the SMS log.
- Farmers can ask not to receive SMS. Messages to them are logged as not sent, and consent is then taken on a signed paper form.
- Live satellite analyses from the public explorer are limited to 20 per client address per hour.
- The daily run requires `Authorization: Bearer <CRON_SECRET>`, compared in constant time. The USSD callback can require a shared secret (`SKYSCORE_USSD_SECRET`).
- Decisions, disbursements, settlements, repayments, staff changes and policy changes are written to the `events` audit trail.
- The system stores the field boundary and the farmer details collected with consent. Satellite imagery is public data.
