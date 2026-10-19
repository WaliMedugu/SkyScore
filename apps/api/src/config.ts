import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
/** Serverless build (Vercel): the API is bundled into one file. Locally the source lives three levels below the repo root. */
export const SERVERLESS = process.env.SKYSCORE_SERVERLESS === "1";
export const ROOT = SERVERLESS ? here : resolve(here, "..", "..", "..");
export const WEB_DIST = join(ROOT, "apps", "web", "dist");

/** Load KEY=VALUE pairs from the repo-root .env (if any) without overriding real env vars. */
function loadDotEnv() {
  const p = join(ROOT, ".env");
  if (!existsSync(p)) return;
  for (const line of readFileSync(p, "utf8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].replace(/^["']|["']$/g, "");
  }
}
loadDotEnv();

const env = process.env;
export const config = {
  port: Number(env.PORT ?? 8080),
  host: env.HOST ?? "0.0.0.0",
  /** Each request must finish its own work (no background jobs between requests). */
  serverless: SERVERLESS,
  /** Supabase Postgres, through the transaction pooler (port 6543). */
  databaseUrl: env.DATABASE_URL ?? "",
  /** Supabase project URL: Auth issues staff sessions and publishes the keys that verify them. */
  supabaseUrl: (env.SUPABASE_URL ?? "").replace(/\/+$/, ""),
  /** Server-only Supabase key, used to create and manage staff accounts. */
  supabaseSecretKey: env.SUPABASE_SECRET_KEY ?? "",
  /** Bearer token Vercel Cron sends to /api/v1/cron/*. */
  cronSecret: env.CRON_SECRET ?? "",
  /** First season year read for a field's history. */
  historyFrom: Number(env.SKYSCORE_HISTORY_FROM ?? 2018),
  // The service code a telecom operator assigns (through Africa's Talking). Empty until one is issued.
  ussdCode: (env.SKYSCORE_USSD_CODE ?? "").trim(),
  /** If set, USSD callbacks must carry ?key=<secret> (Africa's Talking callback URL). */
  ussdSecret: env.SKYSCORE_USSD_SECRET ?? "",
  /** Secret mixed into BVN hashes, so a copied table can't be matched against known BVNs. Set once; never change it. */
  bvnPepper: env.SKYSCORE_BVN_PEPPER ?? "",
  sms: {
    /** "termii" or "africastalking"; empty means SMS is not configured. */
    provider: (env.SMS_PROVIDER ?? "").toLowerCase(),
    senderId: env.SMS_SENDER_ID ?? "SkyScore",
    /** Termii shows each account's base URL on its dashboard. */
    termiiBaseUrl: (env.TERMII_BASE_URL ?? "https://api.ng.termii.com").replace(/\/+$/, ""),
    termiiApiKey: env.TERMII_API_KEY ?? "",
    /** "dnd" delivers transactional messages and one-time codes to numbers on Do Not Disturb. */
    termiiChannel: env.TERMII_CHANNEL ?? "dnd",
    atUsername: env.AT_USERNAME ?? "",
    atApiKey: env.AT_API_KEY ?? "",
  },
  bvn: {
    dojahAppId: env.DOJAH_APP_ID ?? "",
    dojahSecretKey: env.DOJAH_SECRET_KEY ?? "",
    dojahBaseUrl: (env.DOJAH_BASE_URL ?? "https://api.dojah.io").replace(/\/+$/, ""),
  },
  /** Where farmers send repayments: shown on USSD and in receipts. */
  collection: {
    bank: env.COLLECTION_BANK ?? "",
    accountNo: env.COLLECTION_ACCOUNT_NO ?? "",
    accountName: env.COLLECTION_ACCOUNT_NAME ?? "",
  },
};
