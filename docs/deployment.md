# Deployment

SkyScore needs one Supabase project for its data and staff accounts. The API and website then run either as one long-running server (a laptop, a virtual machine or a container host) or on Vercel, with the website on the CDN and the API as a serverless function. Both connect to the same database.

## Supabase

### Create the project

1. Create a project in the [Supabase dashboard](https://supabase.com/dashboard). A region close to the API host is best; the Vercel function runs in London (`lhr1`), so `eu-west-2` is a good match.
2. Apply the migrations in `supabase/migrations`, in file-name order. With the [Supabase CLI](https://supabase.com/docs/guides/cli):

   ```bash
   supabase link --project-ref <project-ref>
   ```

   ```bash
   supabase db push
   ```

   Alternatively, paste each file into the SQL editor and run them in order.
3. Give the API its own database login. The migrations create the role `skyscore_api`; set its password in the SQL editor with `alter role skyscore_api password '<a long random password>';`. The API connects as `skyscore_api.<project-ref>` through the transaction pooler, so it never needs the `postgres` password.

### Configure Auth

In **Authentication**:

- **Sign In / Providers**: keep the Email provider on, and turn off **Allow new users to sign up**. Staff accounts are created by an administrator only.
- **URL Configuration**: set the **Site URL** to the production address, and add `https://<your-domain>/account/password` and `http://localhost:8080/account/password` to the redirect URLs. Password-reset emails link to that page.
- **Emails**: for production, configure custom SMTP so that password-reset emails are delivered reliably. Until then an administrator can issue a new one-time password from the console's **Staff** page.

### Collect the settings

| Setting | Where to find it | Variable |
|---|---|---|
| Connection string | **Connect**, then **Transaction pooler** (port 6543), with the user `skyscore_api.<project-ref>` and its password | `DATABASE_URL` |
| Project URL | **Project Settings**, **Data API** | `SUPABASE_URL` |
| Secret key | **Project Settings**, **API Keys**, **Secret keys** | `SUPABASE_SECRET_KEY` |
| Publishable key | **Project Settings**, **API Keys** | `VITE_SUPABASE_PUBLISHABLE_KEY` (website build) |

The secret key and the connection string give full access to the data. Keep them on the server and never ship them to a client. The publishable key is designed to be public: the website and the field app use it only to sign staff in.

### First administrator

With `DATABASE_URL`, `SUPABASE_URL` and `SUPABASE_SECRET_KEY` set in `.env`:

```bash
npm run staff:add -- --email you@example.com --name "Your Name" --role admin
```

The command prints a one-time password. Sign in at `/login` and choose a new password. Further accounts are created from the console's **Staff** page (see [operations.md](operations.md#staff-accounts)).

## Local server

```bash
npm install
```

```bash
npm start
```

`npm start` builds the website, then starts the server on port 8080 on all network interfaces. On start it checks the database connection and prints the local address, the network addresses for other devices and the API reference address. `npm run serve` starts the server without rebuilding the website.

Devices on the same Wi-Fi network or phone hotspot can reach the server at one of the network addresses it prints, for example `http://192.168.1.20:8080`. On Windows, allow Node.js through the firewall for private networks when prompted. See [field-app.md](field-app.md) for connecting the mobile app.

The daily monitoring run is not scheduled on a local server. Call it from a scheduler such as Task Scheduler or cron:

```bash
curl -H "Authorization: Bearer $CRON_SECRET" http://localhost:8080/api/v1/cron/daily
```

## Environment variables

Settings are read from the environment, or from a `.env` file in the repository root (`.env.example` lists them all). Values already set in the environment take precedence over `.env`.

### Required

| Variable | Description |
|---|---|
| `DATABASE_URL` | Supabase Postgres connection string through the transaction pooler (port 6543) |
| `SUPABASE_URL` | Supabase project URL, for example `https://<project-ref>.supabase.co` |
| `SUPABASE_SECRET_KEY` | Supabase secret key. Used to create, update and deactivate staff accounts |
| `CRON_SECRET` | Long random string. The daily run must be called with `Authorization: Bearer <CRON_SECRET>` |
| `SKYSCORE_BVN_PEPPER` | Long random string mixed into stored BVN hashes. Set it once and never change it: a new value makes earlier hashes unusable for duplicate checks |

### Providers

| Variable | Default | Description |
|---|---|---|
| `SMS_PROVIDER` | none | `termii` or `africastalking`. Without it, messages are logged as not sent and consent codes can't be sent |
| `SMS_SENDER_ID` | `SkyScore` | Registered sender ID |
| `TERMII_API_KEY` | none | Termii API key |
| `TERMII_BASE_URL` | `https://api.ng.termii.com` | Termii base URL shown in the Termii dashboard |
| `TERMII_CHANNEL` | `dnd` | Termii route. The DND route reaches numbers on the Do-Not-Disturb list, which transactional messages need |
| `AT_USERNAME`, `AT_API_KEY` | none | Africa's Talking credentials |
| `DOJAH_APP_ID`, `DOJAH_SECRET_KEY` | none | Dojah credentials for BVN checks |
| `DOJAH_BASE_URL` | `https://api.dojah.io` | Dojah base URL |

### Repayments and USSD

| Variable | Default | Description |
|---|---|---|
| `COLLECTION_BANK` | `Ecobank` | Bank that receives repayments |
| `COLLECTION_ACCOUNT_NO` | none | Collection account number shown to farmers on USSD and SMS |
| `COLLECTION_ACCOUNT_NAME` | none | Collection account name |
| `SKYSCORE_USSD_CODE` | none | The USSD service code your operator issues; shown to farmers once set |
| `SKYSCORE_USSD_SECRET` | none | When set, the USSD callback must be called with `?key=<secret>` |

### Server

| Variable | Default | Description |
|---|---|---|
| `PORT` | `8080` | HTTP port |
| `HOST` | `0.0.0.0` | Interface to listen on |
| `SKYSCORE_HISTORY_FROM` | `2018` | First season year read for a field's history |
| `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | project values | Read when the website is built. Set them when deploying against a different Supabase project |
| `SKYSCORE_REGION` | `lhr1` | Vercel function region, read at build time |

## Providers

### SMS

- **Termii.** Create an account, register a sender ID (approval can take a few days) and fund the wallet. Set `SMS_PROVIDER=termii`, `TERMII_API_KEY`, `SMS_SENDER_ID`, and `TERMII_BASE_URL` from the dashboard.
- **Africa's Talking.** Create an application, buy or request a sender ID, and set `SMS_PROVIDER=africastalking`, `AT_USERNAME` and `AT_API_KEY`.

Every message is written to the `sms` table first and sent after the database transaction commits, so a slow gateway never holds a connection. Delivery failures are recorded with the provider's error and shown in the console's **SMS log**.

### BVN checks

Create a Dojah application, fund its wallet and set `DOJAH_APP_ID` and `DOJAH_SECRET_KEY`. A BVN given at registration is checked against the farmer's name; a match needs a confidence of at least 80. An empty wallet returns HTTP 503 with a message to top it up.

### USSD

In Africa's Talking, create a USSD service code and set its callback URL to:

```
https://<your-domain>/api/v1/ussd?key=<SKYSCORE_USSD_SECRET>
```

## Vercel

`vercel.json` sets the install and build commands. The build runs `scripts/build-vercel.mjs`, which writes Vercel's Build Output API format directly.

| Output | Contents |
|---|---|
| Static files | The website and the web build of the field app (`/field/`), served from the CDN. Hashed assets are cached for a year. |
| `api` function | The API bundled with esbuild into one ES module. Node.js 24, region `lhr1`, 300-second limit, streaming responses. |
| Cron | `GET /api/v1/cron/daily` every day at 05:00 UTC (06:00 in Nigeria). Vercel sends `CRON_SECRET` as the bearer token. |
| Routes | `/api/*`, `/docs` and `/openapi.json` go to the function. Other paths are served from the static files, with `index.html` as the fallback for client-side routes. |

### Setting up the project

1. In Vercel, choose **Add New**, then **Project**, and import the GitHub repository.
2. Set **Application Preset** to **Other** and keep the root directory as `./`. Leave the build and install commands empty; they come from `vercel.json`.
3. Under **Environment Variables**, add the required variables above and any provider keys, for the Production and Preview environments. Use the same `SKYSCORE_BVN_PEPPER` everywhere the same database is used.
4. Deploy. Every push to the default branch then deploys automatically, and every other branch gets a preview deployment.

The free Hobby plan runs cron jobs once a day, which is what SkyScore needs.

### Deployment Protection

By default, Vercel puts Vercel Authentication in front of preview deployments and generated deployment URLs. Share the production domain listed on the project overview, or change **Settings**, **Deployment Protection** if other URLs must be public.

### Deploying from the command line

Without a Git connection, deploy a local build with the [Vercel CLI](https://vercel.com/docs/cli). This also ships the APK, which is not kept in Git:

```bash
vercel link --project <project-name>
```

```bash
npm run build:apk -- https://<your-domain>
```

```bash
npm run build:vercel
```

```bash
vercel deploy --prebuilt --prod
```

Environment variables changed in the dashboard apply to the next deployment, so deploy again after changing them.

### Building locally

```bash
npm run build:vercel
```

The output is written to `.vercel/output`, in the same layout Vercel deploys.

## Production checklist

- Sign-ups are off in Supabase Auth, and the redirect URLs list the production domain.
- `CRON_SECRET`, `SKYSCORE_BVN_PEPPER` and `SKYSCORE_USSD_SECRET` are long random values, kept in the hosting provider's secret settings.
- The SMS provider's sender ID is approved and its wallet is funded; the same for the Dojah wallet.
- The collection account is set, so USSD and reminder messages tell farmers where to pay.
- Custom SMTP is configured in Supabase for password-reset emails.
- Supabase's database advisors show no warnings (**Advisors** in the dashboard).
- The credit policy is recalibrated once a season of repayment data exists (see [operations.md](operations.md#credit-policy)).
