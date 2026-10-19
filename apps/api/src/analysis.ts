// Satellite analysis jobs: read a field's history from the archives, stream progress, store the result.
import {
  addDays,
  assess,
  bbox as bboxOf,
  centroid,
  areaHa,
  pickFrames,
  polygonKey,
  usableOptical,
  type Assessment,
  type CropKey,
  type FarmerProfile,
  type Offer,
  type OpticalObs,
  type Polygon,
  type SatelliteBundle,
} from "@skyscore/engine";
import { buildBundle, type BundleOptions, type Progress } from "@skyscore/satellite";
import { config } from "./config.ts";
import { businessDate, json, now, one, run } from "./db.ts";
import { getPolicy } from "./policy.ts";
import { http } from "./satellite.ts";
import { id } from "./util.ts";

export type JobEventType = "progress" | "observation" | "partial" | "done" | "error";
export interface JobEvent {
  seq: number;
  type: JobEventType;
  data: unknown;
}

export class Job {
  readonly id = id("job", 12);
  private settle: () => void = () => {};
  /** Resolves once the job is done or has failed (serverless requests wait on it). */
  readonly finished = new Promise<void>((resolve) => (this.settle = resolve));
  status: "running" | "done" | "error" = "running";
  readonly events: JobEvent[] = [];
  readonly listeners = new Set<(e: JobEvent) => void>();
  progress: Progress | null = null;
  partial: unknown = null;
  error: string | null = null;
  readonly startedAt = Date.now();
  constructor(
    readonly analysisId: string,
    readonly key: string,
  ) {}
  emit(type: JobEventType, data: unknown) {
    const e = { seq: this.events.length + 1, type, data };
    this.events.push(e);
    for (const l of this.listeners) l(e);
    if (type === "done" || type === "error") this.settle();
  }
  summary() {
    return {
      id: this.id,
      analysisId: this.analysisId,
      status: this.status,
      progress: this.progress,
      partial: this.partial,
      error: this.error,
      elapsedMs: Date.now() - this.startedAt,
    };
  }
}

const jobs = new Map<string, Job>();
const running = new Map<string, Job>();
export const getJob = (jobId: string) => jobs.get(jobId);

/** Where field data comes from: the satellite archives (the tests substitute saved bundles). */
export type BundleSource = (polygon: Polygon, opts: BundleOptions) => Promise<SatelliteBundle>;
let source: BundleSource = (polygon, opts) => buildBundle(http, polygon, opts);
export function useBundleSource(s: BundleSource) {
  source = s;
}
export const fetchBundle: BundleSource = (polygon, opts) => source(polygon, opts);

/** Neutral profile used when no farmer is attached: no free points. */
export const NO_FARMER: FarmerProfile = { bvnVerified: false, trained: false, cooperative: false, priorOnTimeLoans: 0 };
/** The public explorer scores a field as if a typical applicant brought it: BVN-verified, trained, in a verified collective, first loan. */
export const TYPICAL_FARMER: FarmerProfile = { bvnVerified: true, trained: true, cooperative: true, priorOnTimeLoans: 0 };

export interface StartOptions {
  polygon: Polygon;
  farmId?: string;
  fromYear?: number;
  /** Read the archives again even if a recent analysis exists. */
  fresh?: boolean;
  /** Pace stored-result replays so people can watch the photos arrive (off when nobody is watching). */
  paced?: boolean;
  onDone?: (analysisId: string) => Promise<void> | void;
}

/** Start (or reuse) an analysis for a polygon, with data up to today. */
export async function startAnalysis(o: StartOptions): Promise<Job> {
  const fromYear = o.fromYear ?? config.historyFrom;
  const pkey = polygonKey(o.polygon);
  const key = `${pkey}|${fromYear}`;
  const today = businessDate();

  const live = running.get(key);
  if (live) {
    if (o.onDone) live.listeners.add((e) => void (e.type === "done" && o.onDone?.(live.analysisId)));
    return live;
  }

  // The same field read in the last week: replay the stored photos so every viewer sees the same story.
  if (!o.fresh) {
    const prev = await one<{ id: string }>(
      "SELECT id FROM analyses WHERE polygon_key = ? AND status = 'done' AND as_of >= ? ORDER BY created_at DESC LIMIT 1",
      pkey,
      addDays(today, -7),
    );
    if (prev) {
      const j = new Job(prev.id, key);
      jobs.set(j.id, j);
      running.set(key, j);
      if (o.farmId) await run("UPDATE analyses SET farm_id = COALESCE(farm_id, ?) WHERE id = ?", o.farmId, prev.id);
      void (async () => {
        try {
          const stored = await bundleOf(prev.id);
          if (stored) await replayStored(j, stored, o.paced ?? true);
          if (o.onDone) await o.onDone(prev.id);
          j.status = "done";
          j.emit("done", { analysisId: prev.id, reused: true });
        } catch (e) {
          j.status = "error";
          j.error = e instanceof Error ? e.message : String(e);
          j.emit("error", { message: j.error });
        } finally {
          running.delete(key);
          setTimeout(() => jobs.delete(j.id), 30 * 60_000).unref();
        }
      })();
      return j;
    }
  }

  const analysisId = id("ana", 12);
  await run(
    "INSERT INTO analyses(id, farm_id, polygon_key, status, as_of, from_year, source, created_at) VALUES(?,?,?,?,?,?,?,?)",
    analysisId,
    o.farmId ?? null,
    pkey,
    "running",
    today,
    fromYear,
    "live",
    now(),
  );
  const job = new Job(analysisId, key);
  jobs.set(job.id, job);
  running.set(key, job);

  void (async () => {
    try {
      const seen: OpticalObs[] = [];
      const bundle = await fetchBundle(o.polygon, {
        asOf: today,
        fromYear,
        onProgress: (p) => {
          job.progress = p;
          if (p.optical) {
            seen.push(p.optical);
            job.emit("observation", { kind: "optical", obs: p.optical });
            if (seen.length % 15 === 0) emitPartial(job, o.polygon, seen);
          } else {
            job.emit("progress", p);
          }
        },
      });
      await run("UPDATE analyses SET status = 'done', bundle = ?, finished_at = ? WHERE id = ?", JSON.stringify(bundle), now(), analysisId);
      if (o.onDone) await o.onDone(analysisId);
      job.status = "done";
      job.emit("done", { analysisId });
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await run("UPDATE analyses SET status = 'error', error = ?, finished_at = ? WHERE id = ?", msg, now(), analysisId).catch(() => {});
      job.status = "error";
      job.error = msg;
      job.emit("error", { message: msg });
    } finally {
      running.delete(key);
      setTimeout(() => jobs.delete(job.id), 30 * 60_000).unref();
    }
  })();
  return job;
}

/** Stream a stored analysis through the same events a live read emits, paced so people can watch (~3.5 s). */
async function replayStored(job: Job, b: SatelliteBundle, paced = true): Promise<SatelliteBundle> {
  const obs = [...b.optical].sort((x, y) => y.date.localeCompare(x.date));
  job.emit("progress", { stage: "search", done: 1, total: 1, message: `${b.scenesFound} photos of this field on record; reading the ${b.optical.length} that cover it.` });
  const seen: OpticalObs[] = [];
  const perTick = Math.max(3, Math.ceil(obs.length / 48));
  for (let i = 0; i < obs.length; i++) {
    seen.push(obs[i]);
    job.emit("observation", { kind: "optical", obs: obs[i] });
    if ((i + 1) % perTick === 0) {
      job.progress = { stage: "optical", done: i + 1, total: obs.length, message: `Read ${obs[i].date}` };
      if ((i + 1) % (perTick * 4) === 0) emitPartial(job, b.polygon, seen);
      if (paced) await new Promise((r) => setTimeout(r, 70));
    }
  }
  emitPartial(job, b.polygon, seen);
  job.emit("progress", { stage: "radar", done: b.radar.length, total: b.radar.length, message: `${b.radar.length} radar passes` });
  job.emit("progress", { stage: "landcover", done: 2, total: 2, message: "Land-cover maps read" });
  job.emit("progress", { stage: "done", done: 1, total: 1, message: `Loaded ${b.optical.length} photos and ${b.radar.length} radar passes.` });
  return b;
}

function emitPartial(job: Job, polygon: Polygon, seen: OpticalObs[]) {
  try {
    const partial: SatelliteBundle = {
      polygon,
      areaHa: areaHa(polygon),
      centroid: centroid(polygon),
      bbox: bboxOf(polygon),
      optical: seen,
      radar: [],
      neighbours: [],
      landCover: { worldCoverCropShare: null, worldCoverClasses: {}, ioCropShareByYear: {} },
      rainfall: [],
      scenesFound: seen.length,
      fetchedAt: new Date().toISOString(),
      sources: [],
    };
    const a = assess({ bundle: partial, farmer: NO_FARMER, policy: getPolicy(), asOf: businessDate() });
    job.partial = {
      seasons: a.seasons.map((s) => ({ year: s.year, label: s.label, peak: s.peak, complete: s.complete })),
      photos: seen.length,
    };
    job.emit("partial", job.partial);
  } catch {
    /* partial results are best-effort */
  }
}

/* ── Reading results ───────────────────────────────────────────────────── */

interface AnalysisRow {
  id: string;
  farm_id: string | null;
  polygon_key: string;
  status: string;
  as_of: string;
  from_year: number;
  source: string;
  bundle: SatelliteBundle | null;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

export const analysisRow = (analysisId: string) => one<AnalysisRow>("SELECT * FROM analyses WHERE id = ?", analysisId);

/** A finished analysis's satellite data. */
export async function bundleOf(analysisId: string): Promise<SatelliteBundle | null> {
  const row = await one<{ bundle: unknown }>("SELECT bundle FROM analyses WHERE id = ? AND status = 'done'", analysisId);
  return json<SatelliteBundle>(row?.bundle);
}

/** The next season a crop can be planted in: this year if its planting month is still ahead. */
export function nextSeasonYear(asOf: string, plantMonth: number) {
  return Number(asOf.slice(0, 4)) + (Number(asOf.slice(5, 7)) >= plantMonth ? 1 : 0);
}

/** The input offer for every crop, so a client can switch crops without another request. */
export async function offersByCrop(analysisId: string, farmer: FarmerProfile): Promise<Record<string, Offer | null>> {
  const b = await bundleOf(analysisId);
  if (!b) return {};
  const policy = getPolicy();
  const asOf = businessDate();
  const out: Record<string, Offer | null> = {};
  for (const crop of Object.keys(policy.crops) as CropKey[]) {
    out[crop] = assess({ bundle: b, farmer, policy, asOf, crop, seasonYear: nextSeasonYear(asOf, policy.crops[crop].plantMonth) }).offer;
  }
  return out;
}

export interface AssessOpts {
  farmer?: FarmerProfile;
  asOf?: string;
  crop?: CropKey;
  companion?: CropKey | null;
  plantingMonth?: number;
  seasonYear?: number;
}

/** Everything a client needs to draw a field's satellite story and score. */
export async function analysisDto(analysisId: string, o: AssessOpts = {}) {
  const row = await analysisRow(analysisId);
  if (!row) return null;
  const base = {
    id: row.id,
    status: row.status,
    source: row.source,
    fetchedAsOf: row.as_of,
    fromYear: row.from_year,
    error: row.error,
    createdAt: row.created_at,
  };
  const b = row.status === "done" ? json<SatelliteBundle>(row.bundle) : null;
  if (!b) return { ...base, ready: false as const };
  const policy = getPolicy();
  const asOf = o.asOf ?? businessDate();
  // Without a season, quote for the next planting of that crop (this year if its planting month is still ahead).
  const plantMonth = o.plantingMonth ?? (o.crop ? policy.crops[o.crop]?.plantMonth : undefined);
  const seasonYear = o.seasonYear ?? (plantMonth ? nextSeasonYear(asOf, plantMonth) : undefined);
  const a: Assessment = assess({
    bundle: b,
    farmer: o.farmer ?? NO_FARMER,
    policy,
    asOf,
    crop: o.crop,
    companion: o.companion,
    plantingMonth: o.plantingMonth,
    seasonYear,
  });
  const clear = new Set(usableOptical(b.optical, policy).map((x) => x.sceneId));
  return {
    ...base,
    ready: true as const,
    asOf,
    polygon: b.polygon,
    areaHa: b.areaHa,
    centroid: b.centroid,
    bbox: b.bbox,
    photosFound: b.scenesFound,
    clearPhotos: a.clearPhotos,
    radarPasses: b.radar.length,
    seasons: a.seasons,
    score: a.score,
    offer: a.offer,
    landCover: b.landCover,
    neighbours: b.neighbours,
    series: {
      optical: b.optical.map((x) => ({ date: x.date, ndvi: x.ndvi, cloud: x.cloud, water: x.water, clear: clear.has(x.sceneId), sceneId: x.sceneId })),
      radar: b.radar.map((r) => ({ date: r.date, rvi: r.rvi, vvDb: r.vvDb, vhDb: r.vhDb })),
    },
    rainfall: b.rainfall,
    frames: pickFrames(b, policy),
    sources: b.sources,
    bundleFetchedAt: b.fetchedAt,
  };
}
