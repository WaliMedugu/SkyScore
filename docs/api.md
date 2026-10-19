# API reference

The REST API is served under `/api/v1`. The OpenAPI 3.1 document is published at `/openapi.json`, and an interactive reference generated from it is available at `/docs` on any running server. This page summarises the conventions and lists every endpoint.

## Conventions

- Requests and responses use JSON. The exceptions are the USSD callback (form data or JSON in, plain text out), event streams (`text/event-stream`), images (`image/png`) and the settlement export (`text/csv`).
- Dates are ISO 8601 strings (`YYYY-MM-DD` for business dates). Money amounts are integers in naira.
- Field boundaries are GeoJSON polygons in longitude, latitude order. A boundary must have at least three corners, lie inside Nigeria, not cross itself, and cover between 0.05 and 50 hectares.
- Phone numbers must be Nigerian mobile numbers (`080…`, `+234…`) and are stored in the local `0…` format.

### Errors

Errors return an HTTP status and a JSON body:

```json
{ "error": { "message": "The code has expired. Send a new one.", "details": [] } }
```

`details` is present for validation errors and lists each problem.

| Status | Meaning |
|---|---|
| 400 | The request is invalid |
| 401 | No session, or the session has expired |
| 403 | The account has no active staff profile, or its role cannot perform this action |
| 404 | The resource or endpoint does not exist |
| 409 | The action conflicts with the current state, for example redeeming a voucher on hold or reusing a bank reference |
| 422 | The request is well formed but cannot be completed, for example an expired consent code |
| 429 | A rate limit was reached |
| 502 | The satellite archive or a provider did not answer as expected |
| 503 | A required service is not configured (SMS, BVN checks, staff administration) or the database is unreachable |

## Authentication

Staff sign in with Supabase Auth and send the access token with each request:

```http
Authorization: Bearer <access token>
```

The website and the field app use the Supabase client libraries, which also refresh the token. To get a token directly:

```http
POST https://<project-ref>.supabase.co/auth/v1/token?grant_type=password
apikey: <publishable key>
Content-Type: application/json

{ "email": "...", "password": "..." }
```

The response's `access_token` is the bearer token; it expires after an hour and is renewed with the `refresh_token`. The API checks the token's signature against the project's published keys, then requires an active staff profile.

| Role | Typical use |
|---|---|
| `officer` | Loan officer: reviews applications, records repayments, settles payments, manages dealers and the credit policy |
| `agent` | Field agent: registers farmers and fields, creates applications, collects consent |
| `dealer` | Agro-dealer: looks up and redeems vouchers, sees the shop's payments |
| `admin` | Manages staff accounts, and passes every role check |

A new account must change its one-time password before using the console; the clients send `POST /me/password-changed` after the change.

## Endpoints

Paths are relative to `/api/v1`.

### Public

| Method | Path | Description |
|---|---|---|
| GET | `/health` | Service status, version and database connection |
| GET | `/meta` | Business date, USSD code (`null` until one is issued), policy version, score bands, loan caps, pricing, and each crop's package, monthly price index and companions |
| GET | `/stats` | Aggregate, non-personal figures for the public site |
| POST | `/analyses/stream` | Analyse a boundary and stream the events and the result in one response |
| POST | `/analyses` | Start an analysis job; returns `jobId` and `analysisId` (202) |
| GET | `/analyses/{id}` | Scored analysis for a typical applicant. Query: `crop`, `plantingMonth`, `seasonYear`, `asOf` |
| GET | `/jobs/{id}` | Job status and the latest partial result |
| GET | `/jobs/{id}/events` | Job events as server-sent events. Resume with `Last-Event-ID` or `?after=` |
| GET | `/scenes/{sceneId}/image` | One time-lapse frame as a 256-pixel PNG. Query: `bbox` (required), `kind` (`rgb` or `ndvi`) |
| POST | `/ussd` | USSD gateway callback |
| GET | `/cron/daily` | The daily run. Requires `Authorization: Bearer <CRON_SECRET>` |

### Account (any signed-in role)

| Method | Path | Description |
|---|---|---|
| GET | `/me` | The signed-in staff member, and their shop for dealers |
| POST | `/me/password-changed` | Clear the must-change-password flag after a password change |
| GET | `/policy` | The live credit policy |

### Collectives (agent, officer)

| Method | Path | Description |
|---|---|---|
| GET | `/collectives` | Collectives with members, open loans, what they owe, members in arrears and land evidence waiting |
| POST | `/collectives` | Register a collective (`name`, `kind`, `state`, optional registration details, executives, bank account and harvest buyer). Starts `PENDING` |
| GET | `/collectives/{id}` | Registration, executives, book (`exposure`, `arrears`, on-time record, limit), members and history |
| PATCH | `/collectives/{id}` | Update details. Changing the name, kind or registration details of a verified collective returns it to `PENDING` |
| POST | `/collectives/{id}/verify` | Officer: verify the registration, or reinstate a suspended collective (`note`). Not by whoever registered it |
| POST | `/collectives/{id}/suspend` | Officer: suspend, with the reason (`note`) |

### Farmers and fields (agent, officer)

| Method | Path | Description |
|---|---|---|
| GET | `/farmers` | List or search farmers. Query: `q` (name, phone, hub, collective), `collectiveId` (or `none`), `limit`, `offset` |
| POST | `/farmers` | Register a farmer. Requires `consent: true`; `collectiveId` and `memberRole` put them in their collective. A BVN given here is checked when BVN checks are configured |
| POST | `/farmers/{id}/collective` | Put the farmer in a collective, change their role, or take them out (`collectiveId`, `role`) |
| GET | `/farmers/{id}` | Farmer with fields, applications, loans and recent SMS |
| POST | `/farmers/{id}/verify-bvn` | Check the farmer's BVN against their name (`bvn`) |
| POST | `/farmers/{id}/ussd-pin` | Set the farmer's four-digit USSD PIN (`pin`) |
| POST | `/farmers/{id}/sms` | Switch SMS on or off for the farmer (`on`) |
| GET | `/farms` | List fields. Query: `farmerId`, `limit` |
| POST | `/farms` | Register a field (`farmerId`, `polygon`, `crop`, optional `name`, `plantingMonth`, `tenure`, `place`, `state`, `mapMethod`). Refuses a boundary that takes in more than 10% of a registered field |
| GET | `/farms/{id}` | Field detail |
| GET | `/farms/{id}/analysis` | The field's satellite history, scored for its farmer. Query: `asOf` |
| POST | `/farms/{id}/analyse` | Run the analysis again. Query: `fresh=1` to read the archives again |
| GET | `/farms/{id}/land` | The field's land evidence, newest first |
| POST | `/farms/{id}/land` | Record land evidence (`tenure`, `issuedBy`, `holderName`, `attestedBy`, `boundaryWitness`, and `documentRef`, `issuedOn`, `validUntil`, `holderRelation`, `holderConsent` as needed) |
| POST | `/farms/{id}/land/check` | Officer: `VERIFIED` or `REJECTED` with a `note`. Not by whoever recorded it |

### Applications and loans

| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/applications` | agent, officer | List applications. Query: `status`, `season`, `consent=waiting` |
| POST | `/applications` | agent, officer | Create an application for a field (`farmId`, optional `seasonYear`, `crop`, `plantingMonth` from 4 to 8, `companionCrop`) |
| POST | `/applications/stream` | agent, officer | Create an application and stream its analysis; ends with an `application` event |
| GET | `/applications/{id}` | agent, officer | Application with assessment, offer and history |
| POST | `/applications/{id}/decision` | officer | Approve or decline (`action`, `note`) |
| POST | `/applications/{id}/otp` | agent, officer | Text the farmer a six-digit consent code |
| POST | `/applications/{id}/accept` | agent, officer | Accept with the consent code (`otp`); opens the loan and its vouchers |
| POST | `/applications/{id}/accept-in-person` | officer | Accept with a signed paper consent form (`formRef`) |
| POST | `/applications/{id}/consent-form` | agent, officer | Capture a signed consent form (`formRef`). From an officer the loan opens (201); from an agent the form waits for an officer (202) |
| POST | `/applications/{id}/consent-form/return` | officer | Send a captured form back to the agent (`note`) |
| POST | `/applications/{id}/rescore` | officer | Score again under the current policy, or retry a failed analysis |
| GET | `/loans` | agent, officer | List loans. Query: `state`, `health`, `season`, `farmerId` |
| GET | `/loans/{id}` | agent, officer | Loan with ledger, vouchers, repayments, payments, alerts, history and the season chart |
| POST | `/loans/{id}/monitor` | agent, officer | Check the field from space now, or `asOf` a date |
| POST | `/loans/{id}/repayments` | officer | Record money received (`amount`, `channel`, `bankReference`) |

### Vouchers and dealers

| Method | Path | Roles | Description |
|---|---|---|---|
| GET | `/vouchers` | dealer, agent, officer | List vouchers. Dealers see their own redemptions. Query: `status`, `dealerId` |
| GET | `/vouchers/{code}` | dealer, agent, officer | Look up a voucher |
| POST | `/vouchers/{code}/redeem` | dealer, officer | Hand over the inputs: draws the loan and queues the dealer's payment. Officers pass `dealerId` |
| GET | `/dealers` | agent, officer | Agro-dealers with redemptions and pending payments |
| POST | `/dealers` | officer | Register an agro-dealer, with bank details |
| GET | `/dealers/{id}` | dealer, agent, officer | Dealer with redeemed vouchers and payments. Dealers can only read their own |
| PATCH | `/dealers/{id}` | officer | Update a dealer's details, bank details or status |

### Settlement (officer)

| Method | Path | Description |
|---|---|---|
| GET | `/settlement/payouts` | Payment instructions. Query: `status` (`PENDING`, `SETTLED`, `FAILED`) |
| GET | `/settlement/payouts.csv` | Payment instructions as CSV for the bank's bulk-payment upload. Query: `status` (default `PENDING`) |
| POST | `/settlement/payouts/{id}` | Mark an instruction settled (`outcome: "SETTLED"`, `bankReference`) or failed (`outcome: "FAILED"`, `note`) |

### Portfolio (agent, officer)

| Method | Path | Description |
|---|---|---|
| GET | `/portfolio/summary` | Book totals, health, repayment and on-time rates, the settlement queue, and `lens`: women and men compared, and youth reach |
| GET | `/portfolio/map` | Every field as GeoJSON with its status |
| GET | `/portfolio/returning` | Farmers whose last loan has closed, with next season and next limit (`READY`, `APPLIED` or `OWES`) |
| GET | `/alerts` | Monitoring alerts and farmer callback requests. Query: `status` |
| POST | `/alerts/{id}/ack` | Acknowledge an alert |
| GET | `/sms` | SMS log with delivery status; one-time codes are masked. Query: `phone`, `limit` |
| GET | `/events` | Activity and audit log. Query: `entity`, `entityId`, `limit` |

### Credit policy (officer)

| Method | Path | Description |
|---|---|---|
| GET | `/policy/versions` | Every policy version with its note and author |
| PATCH | `/policy` | Change part of the policy; the change is validated and saved as a new version |
| POST | `/policy/reset` | Return to the calibrated defaults, as a new version |

### Staff (admin)

| Method | Path | Description |
|---|---|---|
| GET | `/staff` | Staff accounts |
| POST | `/staff` | Create an account (`email`, `fullName`, `role`, optional `phone`, `title`, `dealerId`). Returns the one-time password once |
| PATCH | `/staff/{id}` | Change details, role, dealer link or status. Deactivating also blocks sign-in |
| POST | `/staff/{id}/reset-password` | Issue a new one-time password |

## Streaming analysis

```http
POST /api/v1/analyses/stream
Content-Type: application/json

{
  "polygon": { "type": "Polygon", "coordinates": [[[7.4301, 10.6402], [7.4312, 10.6402], [7.4312, 10.6411], [7.4301, 10.6411], [7.4301, 10.6402]]] },
  "crop": "maize"
}
```

The response is a server-sent event stream:

| Event | Data |
|---|---|
| `progress` | Stage (`search`, `optical`, `radar`, `neighbours`, `landcover`, `rainfall`, `done`), counts and a message |
| `observation` | One satellite reading, as it is processed |
| `partial` | Interim season results and score |
| `done` | The analysis finished |
| `error` | The analysis failed, with a message |
| `result` | The scored analysis for a typical applicant, with `offers` for every crop |
| `ping` | Keep-alive, sent every 15 seconds while the job works |

Optional body fields: `fromYear` (first season to read, default 2018) and `fresh` (ignore stored results).

A field analysed in the last seven days is answered from the stored result. Other fields are read live from the satellite archives, limited to 20 analyses per client address per hour.

`POST /applications/stream` works the same way for staff, with the body `{ "farmId": "..." }`, and ends with an `application` event that holds the scored application.

## USSD callback

```http
POST /api/v1/ussd?key=<secret>
Content-Type: application/x-www-form-urlencoded

sessionId=ATUid_1&serviceCode=*384*12345%23&phoneNumber=08031234567&text=1
```

`text` holds the menu choices so far, separated by `*`. The reply is plain text beginning with `CON` (the session continues) or `END`. The `key` parameter is required when `SKYSCORE_USSD_SECRET` is set.

## Daily run

```http
GET /api/v1/cron/daily
Authorization: Bearer <CRON_SECRET>
```

Checks up to 500 open loans from space (those not checked in the last 20 hours, stalest first, within four minutes), marks loans still owing after their due date as defaulted, and expires vouchers past their expiry date. The response lists each loan's result:

```json
{ "date": "2026-10-19", "due": 19, "checked": 19, "failed": 0, "defaulted": 0, "expired": 0, "results": [] }
```

## Caching

| Path | `Cache-Control` |
|---|---|
| `/scenes/{sceneId}/image` | `public, max-age=604800, s-maxage=31536000, immutable` |
| `/stats` | `public, max-age=30, s-maxage=60` |

## Example session

```bash
curl -s https://<your-domain>/api/v1/health
```

```bash
TOKEN=$(curl -s -X POST "https://<project-ref>.supabase.co/auth/v1/token?grant_type=password" -H "apikey: <publishable key>" -H "content-type: application/json" -d '{"email":"<email>","password":"<password>"}' | jq -r .access_token)
```

```bash
curl -s https://<your-domain>/api/v1/portfolio/summary -H "authorization: Bearer $TOKEN"
```
