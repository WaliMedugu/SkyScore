// Postgres access: one pool through the Supabase transaction pooler, async query helpers,
// and transactions that nested calls join automatically.
import { AsyncLocalStorage } from "node:async_hooks";
import postgres from "postgres";
import { config } from "./config.ts";

export type Row = Record<string, unknown>;

/** The small driver surface the API needs. Production uses postgres.js; the tests use PGlite. */
export interface Driver {
  query(text: string, params: unknown[]): Promise<{ rows: Row[]; count: number }>;
  transaction<T>(fn: (d: Driver) => Promise<T>): Promise<T>;
  end(): Promise<void>;
}

/** Postgres timestamps ("2026-10-19 08:15:02.123+00") as ISO strings, so the code compares plain strings. */
export const isoTimestamp = (x: string) => new Date(x.replace(" ", "T").replace(/([+-]\d\d)$/, "$1:00")).toISOString();

function postgresDriver(url: string): Driver {
  const max = config.serverless ? 5 : 10;
  // postgres.js pipelines extra queries onto busy connections, and the Supabase transaction pooler can stall
  // on pipelined queries. At most `max` queries or transactions are in flight, so each connection runs one.
  let active = 0;
  const waiting: (() => void)[] = [];
  const gate = async <T>(fn: () => Promise<T>): Promise<T> => {
    if (active >= max) await new Promise<void>((resolve) => waiting.push(resolve));
    else active++;
    try {
      return await fn();
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  };
  const sql = postgres(url, {
    prepare: false, // the transaction pooler can't keep prepared statements between requests
    max,
    // A long-running server keeps its connections: opening one costs several round trips, which is slow
    // over a poor network. Serverless instances let them go quickly.
    idle_timeout: config.serverless ? 20 : 600,
    connect_timeout: 15,
    onnotice: () => {},
    types: {
      // The code passes JSON as text (JSON.stringify). postgres.js would stringify it again for a json/jsonb
      // parameter and store a JSON string instead of the object, so text goes through unchanged.
      json: { to: 3802, from: [114, 3802], serialize: (x: unknown) => (typeof x === "string" ? x : JSON.stringify(x)), parse: (x: string) => JSON.parse(x) },
      bigint: { to: 20, from: [20], serialize: (x: number) => String(x), parse: (x: string) => Number(x) },
      date: { to: 1082, from: [1082], serialize: (x: string) => x, parse: (x: string) => x },
      timestamptz: { to: 1184, from: [1184, 1114], serialize: (x: string | Date) => (x instanceof Date ? x.toISOString() : x), parse: isoTimestamp },
    },
  });
  // Queries inside a transaction already hold its connection and run one after another.
  const wrap = (s: postgres.Sql | postgres.TransactionSql, gated: boolean): Driver => ({
    async query(text, params) {
      const run = async () => {
        const r = await s.unsafe(text, params as never[]);
        return { rows: r as unknown as Row[], count: r.count };
      };
      return gated ? gate(run) : run();
    },
    transaction: <T>(fn: (d: Driver) => Promise<T>) => gate(() => sql.begin((t) => fn(wrap(t, false))) as Promise<T>),
    end: () => sql.end({ timeout: 5 }),
  });
  return wrap(sql, true);
}

let current: Driver | null = null;
/** Use another driver (the tests run on PGlite). */
export function setDriver(d: Driver) {
  current = d;
}
function driver(): Driver {
  if (!current) {
    if (!config.databaseUrl) throw new Error("DATABASE_URL is not set. Add the Supabase transaction pooler connection string to .env.");
    current = postgresDriver(config.databaseUrl);
  }
  return current;
}
export const closeDb = () => current?.end();

interface TxContext {
  driver: Driver;
  after: (() => Promise<void>)[];
}
const store = new AsyncLocalStorage<TxContext>();
const active = () => store.getStore()?.driver ?? driver();

const numbered = new Map<string, string>();
/** `?` placeholders become `$1, $2, …` (question marks inside quoted strings are left alone). */
function toPg(text: string): string {
  let out = numbered.get(text);
  if (out !== undefined) return out;
  let n = 0;
  let quoted = false;
  out = "";
  for (const ch of text) {
    if (ch === "'") quoted = !quoted;
    out += ch === "?" && !quoted ? `$${++n}` : ch;
  }
  numbered.set(text, out);
  return out;
}

/** Objects and arrays are stored as JSON; undefined is NULL. */
const param = (v: unknown) => (v === undefined ? null : v !== null && typeof v === "object" && !(v instanceof Date) && !(v instanceof Uint8Array) ? JSON.stringify(v) : v);

export async function one<T = Row>(sql: string, ...p: unknown[]): Promise<T | undefined> {
  const r = await active().query(toPg(sql), p.map(param));
  return r.rows[0] as T | undefined;
}
export async function all<T = Row>(sql: string, ...p: unknown[]): Promise<T[]> {
  return (await active().query(toPg(sql), p.map(param))).rows as T[];
}
export async function run(sql: string, ...p: unknown[]): Promise<{ changes: number }> {
  return { changes: (await active().query(toPg(sql), p.map(param))).count };
}

/** Run `fn` in a transaction. Nested calls join the outer one; work queued with `afterCommit` runs once it commits. */
export async function tx<T>(fn: () => Promise<T>): Promise<T> {
  if (store.getStore()) return fn();
  const after: TxContext["after"] = [];
  const out = await driver().transaction((d) => store.run({ driver: d, after }, fn));
  for (const f of after) await f().catch((e) => console.error("After-commit task failed:", e));
  return out;
}

/** Defer slow outside calls (SMS, providers) until the current transaction commits; outside a transaction run now. */
export async function afterCommit(fn: () => Promise<void>) {
  const ctx = store.getStore();
  if (ctx) ctx.after.push(fn);
  else await fn();
}

let clock = () => new Date();
/** Replace the clock (the tests pin dates so their saved satellite data lines up with the season). */
export function useClock(fn: () => Date) {
  clock = fn;
}
const lagos = new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" });
/** Today in Nigeria (WAT): the business date for due dates, voucher expiry and monitoring. */
export const businessDate = () => lagos.format(clock());
export const now = () => clock().toISOString();
/** The calendar day in Nigeria of a timestamp. */
export const lagosDate = (iso: string) => lagos.format(new Date(iso));

/** JSON columns arrive parsed; plain strings (older rows, text columns) are parsed here. */
export const json = <T>(v: unknown): T | null => (v === null || v === undefined ? null : typeof v === "string" ? (JSON.parse(v) as T) : (v as T));

export async function getSetting<T>(key: string): Promise<T | null> {
  return json<T>((await one<{ value: unknown }>("SELECT value FROM settings WHERE key = ?", key))?.value);
}
export async function saveSetting(key: string, value: unknown, by: string | null = null) {
  await run(
    "INSERT INTO settings(key, value, updated_by, updated_at) VALUES(?, ?, ?, now()) ON CONFLICT (key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at",
    key,
    JSON.stringify(value),
    by,
  );
}

/** Audit trail. `actor` is a staff profile id, or null for the system. */
export async function logEvent(entity: string, entityId: string, type: string, message: string, actor?: string | null, data?: unknown) {
  await run(
    "INSERT INTO events(entity, entity_id, type, message, actor, data, created_at) VALUES(?,?,?,?,?,?,?)",
    entity,
    entityId,
    type,
    message,
    actor ?? null,
    data === undefined ? null : JSON.stringify(data),
    now(),
  );
}
