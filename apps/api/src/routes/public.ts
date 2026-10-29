// Public endpoints: health, settings for clients, aggregate figures, the field explorer (analysis jobs and live
// stream), satellite images and the USSD callback.
import { Hono, type Context } from "hono";
import { streamSSE, type SSEStreamingApi } from "hono/streaming";
import { getConnInfo } from "@hono/node-server/conninfo";
import { addDays, polygonKey, type CropKey, type Polygon } from "@skyscore/engine";
import { TYPICAL_FARMER, analysisDto, getJob, offersByCrop, startAnalysis, type Job } from "../analysis.ts";
import type { AppEnv } from "../auth.ts";
import { config } from "../config.ts";
import { businessDate, one } from "../db.ts";
import { landReport } from "../land.ts";
import { getPolicy } from "../policy.ts";
import { publicStats } from "../portfolio.ts";
import { sceneImage } from "../satellite.ts";
import { AnalysisCreateSchema, AnalysisStreamSchema, UssdSchema } from "../schemas.ts";
import { ussdReply } from "../ussd.ts";
import { ApiError, badRequest, body, notFound } from "../util.ts";

export const VERSION = "2.0.0";
export const publicRoutes = new Hono<AppEnv>();

publicRoutes.get("/health", async (c) => {
  let database = "ok";
  try {
    await one("SELECT 1");
  } catch {
    database = "unreachable";
  }
  return c.json({ ok: database === "ok", service: "skyscore-api", version: VERSION, database, time: new Date().toISOString() }, database === "ok" ? 200 : 503);
});

/** Settings the clients need: business date, score bands, pricing, crops and their input packages. */
publicRoutes.get("/meta", (c) => {
  const p = getPolicy();
  return c.json({
    version: VERSION,
    businessDate: businessDate(),
    ussdCode: config.ussdCode || null,
    policyVersion: p.version,
    bands: p.score.bands,
    caps: p.lending.caps,
    interestFlat: p.lending.interestFlat,
    insurancePremium: p.lending.insurancePremium,
    crops: Object.values(p.crops).map((cr) => ({
      key: cr.key,
      label: cr.label,
      hausa: cr.hausa,
      plantMonth: cr.plantMonth,
      maturityDays: cr.maturityDays,
      yieldT: cr.yieldT,
      pricePerT: cr.pricePerT,
      priceIndex: cr.priceIndex,
      companions: cr.companions ?? [],
      items: cr.items,
    })),
  });
});

/** Aggregate, non-personal figures for the public site. */
publicRoutes.get("/stats", async (c) => c.json(await publicStats(), 200, { "cache-control": "public, max-age=30, s-maxage=60" }));

/* ── Field explorer: analyse any field ─────────────────────────────────── */

function clientIp(c: Context): string {
  const fwd = c.req.header("x-forwarded-for")?.split(",")[0]?.trim();
  if (fwd) return fwd;
  try {
    return getConnInfo(c).remote.address ?? "local";
  } catch {
    return "local";
  }
}

// Live satellite reads are heavy, so each address gets 20 an hour (recently analysed fields are free).
const hits = new Map<string, number[]>();
function allowLive(ip: string, max = 20, windowMs = 3_600_000): boolean {
  const t = Date.now();
  const recent = (hits.get(ip) ?? []).filter((x) => t - x < windowMs);
  if (recent.length >= max) return false;
  recent.push(t);
  hits.set(ip, recent);
  return true;
}

async function startPublic(c: Context, b: { polygon: unknown; fromYear?: number; fresh?: boolean }) {
  const polygon = b.polygon as Polygon;
  const recent = await one("SELECT 1 FROM analyses WHERE polygon_key = ? AND status = 'done' AND as_of >= ?", polygonKey(polygon), addDays(businessDate(), -7));
  if ((!recent || b.fresh) && !allowLive(clientIp(c))) throw new ApiError(429, "Too many analyses from this address. Try again within the hour.");
  return startAnalysis({ polygon, fromYear: b.fromYear, fresh: b.fresh });
}

publicRoutes.post("/analyses", async (c) => {
  const job = await startPublic(c, await body(c, AnalysisCreateSchema));
  return c.json({ jobId: job.id, analysisId: job.analysisId, status: job.status }, 202);
});

const DATE = /^\d{4}-\d{2}-\d{2}$/;

publicRoutes.get("/analyses/:id", async (c) => {
  const q = c.req.query();
  const crops = getPolicy().crops;
  const dto = await analysisDto(c.req.param("id"), {
    farmer: TYPICAL_FARMER,
    asOf: q.asOf && DATE.test(q.asOf) ? q.asOf : undefined,
    crop: q.crop && q.crop in crops ? (q.crop as CropKey) : undefined,
    plantingMonth: q.plantingMonth && /^(1[0-2]|[1-9])$/.test(q.plantingMonth) ? Number(q.plantingMonth) : undefined,
    seasonYear: q.seasonYear && /^20\d\d$/.test(q.seasonYear) ? Number(q.seasonYear) : undefined,
  });
  if (!dto) throw notFound("Analysis");
  return c.json({ ...dto, profile: "TYPICAL_APPLICANT" });
});

/** Land check of an analysed plot, for land-backed lending: land use each year, building, floods, competing claims. */
publicRoutes.get("/analyses/:id/land", async (c) => {
  const report = await landReport(c.req.param("id"));
  if (!report) throw notFound("Analysis");
  return c.json(report);
});

publicRoutes.get("/jobs/:id", (c) => {
  const job = getJob(c.req.param("id"));
  if (!job) throw notFound("Job");
  return c.json(job.summary());
});

/** Pump a job's events into a server-sent-events stream until it finishes (with a heartbeat while it works). */
export async function pipeJob(stream: SSEStreamingApi, job: Job, from = 0) {
  let sent = Math.max(0, Math.min(from, job.events.length));
  let wake = () => {};
  let aborted = false;
  const listener = () => wake();
  job.listeners.add(listener);
  stream.onAbort(() => {
    aborted = true;
    wake();
  });
  try {
    while (!aborted) {
      while (sent < job.events.length && !aborted) {
        const e = job.events[sent];
        await stream.writeSSE({ id: String(e.seq), event: e.type, data: JSON.stringify(e.data) });
        sent = e.seq;
      }
      if (job.status !== "running") break;
      const woke = await new Promise<boolean>((resolve) => {
        const t = setTimeout(() => resolve(false), 15_000);
        wake = () => {
          clearTimeout(t);
          resolve(true);
        };
      });
      if (!woke && !aborted) await stream.writeSSE({ event: "ping", data: "{}" });
    }
  } finally {
    job.listeners.delete(listener);
  }
  return !aborted;
}

/** Server-sent events: every photo as it is read, partial scores, then done/error. Resumable with Last-Event-ID. */
publicRoutes.get("/jobs/:id/events", (c) => {
  const job = getJob(c.req.param("id"));
  if (!job) throw notFound("Job");
  const from = Number(c.req.header("last-event-id") ?? c.req.query("after") ?? 0) || 0;
  return streamSSE(c, async (stream) => {
    await pipeJob(stream, job, from);
  });
});

/**
 * Analyse a field in one request: the live events, then a final `result` event carrying the scored analysis
 * and an offer for every crop. Nothing depends on a later request reaching the same server (serverless-safe).
 */
publicRoutes.post("/analyses/stream", async (c) => {
  const b = await body(c, AnalysisStreamSchema);
  const job = await startPublic(c, b);
  const crop = b.crop && b.crop in getPolicy().crops ? (b.crop as CropKey) : undefined;
  return streamSSE(c, async (stream) => {
    const open = await pipeJob(stream, job);
    if (!open || job.status !== "done") return;
    const analysis = await analysisDto(job.analysisId, { farmer: TYPICAL_FARMER, crop });
    await stream.writeSSE({
      event: "result",
      data: JSON.stringify({ ...analysis, profile: "TYPICAL_APPLICANT", offers: await offersByCrop(job.analysisId, TYPICAL_FARMER) }),
    });
  });
});

/** One time-lapse frame (true colour or greenness) for a field. Cached for every instance. */
publicRoutes.get("/scenes/:sceneId/image", async (c) => {
  const q = c.req.query();
  const bbox = (q.bbox ?? "").split(",").map(Number) as [number, number, number, number];
  if (bbox.length !== 4 || bbox.some((v) => !Number.isFinite(v))) throw badRequest("bbox=minLng,minLat,maxLng,maxLat is required.");
  const kind = q.kind === "ndvi" ? "ndvi" : "rgb";
  try {
    const img = await sceneImage(c.req.param("sceneId"), bbox, kind);
    return c.body(new Uint8Array(img.data), 200, { "content-type": img.type, "cache-control": "public, max-age=604800, s-maxage=31536000, immutable" });
  } catch (e) {
    if (e instanceof Error && /^Bad /.test(e.message)) throw badRequest(e.message);
    throw new ApiError(502, "The satellite archive didn't return this photo. Try again.");
  }
});

/* ── USSD (Africa's Talking callback) ───────────────────────────────────── */

publicRoutes.post("/ussd", async (c) => {
  if (config.ussdSecret && c.req.query("key") !== config.ussdSecret) return c.text("END Not allowed.", 403);
  const ct = c.req.header("content-type") ?? "";
  const raw = ct.includes("application/json") ? await c.req.json().catch(() => ({})) : await c.req.parseBody();
  const r = UssdSchema.safeParse(raw);
  if (!r.success) return c.text("END Invalid request.", 400);
  return c.text(await ussdReply(r.data.phoneNumber, r.data.text));
});
