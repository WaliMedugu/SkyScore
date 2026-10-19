// Test harness: every test file gets an in-memory Postgres (PGlite) with the real migrations, locally signed
// Supabase-style sessions, and recording fakes for SMS, BVN checks, staff accounts and satellite reads
// (fed with real saved field data). Environment is set before any app module loads its configuration.
import { randomUUID } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { PGlite } from "@electric-sql/pglite";
import { SignJWT, exportJWK, generateKeyPair } from "jose";
import type { Polygon, SatelliteBundle } from "@skyscore/engine";
import type { Driver } from "../src/db.ts";

process.env.SUPABASE_URL = "https://test.supabase.co";
process.env.CRON_SECRET = "test-cron-secret";
process.env.SKYSCORE_BVN_PEPPER = "test-pepper";
process.env.DATABASE_URL = "";
process.env.SMS_PROVIDER = "";

const here = dirname(fileURLToPath(import.meta.url));
const migrations = join(here, "..", "..", "..", "supabase", "migrations");

const { setDriver, isoTimestamp, useClock } = await import("../src/db.ts");
const { useSigningKeys } = await import("../src/auth.ts");
const { useSmsGateway } = await import("../src/providers/sms.ts");
const { useBvnChecker } = await import("../src/providers/bvn.ts");
const { useAuthAdmin } = await import("../src/staff.ts");
const { useBundleSource } = await import("../src/analysis.ts");
const { polygonKey } = await import("@skyscore/engine");

/* ── Database ──────────────────────────────────────────────────────────── */

export const pg = new PGlite({
  parsers: { 1184: isoTimestamp, 1114: isoTimestamp, 20: Number, 1082: (x: string) => x },
});
// Supabase provides auth.users; the security migration only concerns Supabase's client roles.
await pg.exec("CREATE SCHEMA auth; CREATE TABLE auth.users (id uuid PRIMARY KEY, email text);");
for (const f of readdirSync(migrations).filter((f) => f.endsWith(".sql") && !f.includes("security")).sort()) {
  await pg.exec(readFileSync(join(migrations, f), "utf8"));
}
type Q = Pick<PGlite, "query">;
const wrap = (q: Q): Driver => ({
  async query(text, params) {
    const r = await q.query<Record<string, unknown>>(text, params);
    return { rows: r.rows, count: r.affectedRows ?? r.rows.length };
  },
  transaction: (fn) => pg.transaction((t) => fn(wrap(t))),
  end: () => pg.close(),
});
setDriver(wrap(pg));

/* ── Sessions ──────────────────────────────────────────────────────────── */

const { publicKey, privateKey } = await generateKeyPair("ES256");
const jwk = { ...(await exportJWK(publicKey)), alg: "ES256", kid: "test-key", use: "sig" };
useSigningKeys({ keys: [jwk] });

/** A Supabase-style access token for a user. */
export async function tokenFor(userId: string, opts: { issuer?: string; expiresIn?: string } = {}) {
  return new SignJWT({ role: "authenticated" })
    .setProtectedHeader({ alg: "ES256", kid: "test-key" })
    .setSubject(userId)
    .setIssuer(opts.issuer ?? "https://test.supabase.co/auth/v1")
    .setAudience("authenticated")
    .setIssuedAt()
    .setExpirationTime(opts.expiresIn ?? "1h")
    .sign(privateKey);
}

/** A staff member with an auth identity and a profile, plus a signed-in token. */
export async function staff(role: "officer" | "agent" | "dealer" | "admin", opts: { dealerId?: string; name?: string; active?: boolean } = {}) {
  const id = randomUUID();
  const email = `${role}-${id.slice(0, 8)}@skyscore.test`;
  await pg.query("INSERT INTO auth.users(id, email) VALUES($1, $2)", [id, email]);
  await pg.query(
    "INSERT INTO profiles(id, full_name, email, role, dealer_id, active) VALUES($1, $2, $3, $4, $5, $6)",
    [id, opts.name ?? `Test ${role}`, email, role, opts.dealerId ?? null, opts.active ?? true],
  );
  return { id, email, token: await tokenFor(id) };
}

export async function dealer(name = "Albarka Agro Inputs") {
  const id = `dlr_${randomUUID().slice(0, 8)}`;
  await pg.query("INSERT INTO dealers(id, name, state, bank_name, account_no, account_name) VALUES($1, $2, 'Kaduna', 'Ecobank', '0123456789', $2)", [id, name]);
  return id;
}

/* ── Outside services ──────────────────────────────────────────────────── */

export const sms: { to: string; body: string }[] = [];
useSmsGateway({
  name: "test",
  async send(to, body) {
    sms.push({ to, body });
    return { provider: "test", messageId: `msg_${sms.length}` };
  },
});
/** The last one-time code texted to a number. */
export const lastCode = (phone: string) => [...sms].reverse().find((m) => m.to === phone && /code is \d{6}/.test(m.body))?.body.match(/\d{6}/)?.[0];

// A BVN ending in 000 belongs to someone else in these tests.
useBvnChecker({
  async validate(bvn, firstName, lastName) {
    const ok = !bvn.endsWith("000");
    return { verified: ok, nameMatch: ok, provider: "test", reference: null, message: ok ? `BVN matches ${firstName} ${lastName}.` : "The name on this BVN doesn't match." };
  },
});

useAuthAdmin({
  async createUser(email) {
    const id = randomUUID();
    await pg.query("INSERT INTO auth.users(id, email) VALUES($1, $2)", [id, email]);
    return { id };
  },
  async setPassword() {},
  async setBanned() {},
});

/* ── Satellite data: real saved fields ─────────────────────────────────── */

export interface Fixture {
  key: string;
  crop: string;
  polygon: Polygon;
  bundle: SatelliteBundle;
}
export const fields: Record<string, Fixture> = {};
for (const f of readdirSync(join(here, "fixtures")).filter((f) => f.endsWith(".json"))) {
  const fx = JSON.parse(readFileSync(join(here, "fixtures", f), "utf8")) as Fixture;
  fields[fx.key] = fx;
}
export const satelliteReads: string[] = [];
useBundleSource(async (polygon, opts) => {
  const fx = Object.values(fields).find((f) => polygonKey(f.polygon) === polygonKey(polygon));
  if (!fx) throw new Error("No satellite data for this field in the tests.");
  satelliteReads.push(fx.key);
  const optical = fx.bundle.optical.filter((o) => o.date <= opts.asOf);
  optical.forEach((o, i) => opts.onProgress?.({ stage: "optical", done: i + 1, total: optical.length, message: `Read ${o.date}`, optical: o }));
  return { ...fx.bundle, optical, radar: fx.bundle.radar.filter((r) => r.date <= opts.asOf) };
});

/* ── Clock ─────────────────────────────────────────────────────────────── */

/** Pin the business date (the saved data runs to October 2026). */
export const setToday = (date: string) => useClock(() => new Date(`${date}T10:00:00Z`));
setToday("2026-05-20");
