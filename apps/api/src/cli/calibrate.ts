// Re-score every registered field under the live credit policy, with its farmer's own profile, as of today.
// Read-only: use it to see what a policy change does to the fields on file. Compare with the stored decision.
//
//   npm run calibrate
//   npm run calibrate -- --all     also score explorer analyses that have no farmer (as a typical applicant)
import { parseArgs } from "node:util";
import { assess, type CropKey, type SatelliteBundle } from "@skyscore/engine";
import { TYPICAL_FARMER } from "../analysis.ts";
import { all, businessDate, closeDb, json } from "../db.ts";
import { refreshPolicy } from "../policy.ts";
import { collectivesOf, farmerProfile, type FarmerRow } from "../views.ts";

const { values } = parseArgs({ options: { all: { type: "boolean", default: false } } });

try {
  const policy = await refreshPolicy(true);
  const asOf = businessDate();
  const rows = await all<FarmerRow & { farm_name: string | null; crop: CropKey | null; bundle: unknown; analysis_id: string; decision: string | null }>(
    `SELECT fa.*, fm.name AS farm_name, fm.crop, a.bundle, a.id AS analysis_id,
            (SELECT ap.status FROM applications ap WHERE ap.farm_id = fm.id ORDER BY ap.created_at DESC LIMIT 1) AS decision
       FROM analyses a
       LEFT JOIN farms fm ON fm.analysis_id = a.id
       LEFT JOIN farmers fa ON fa.id = fm.farmer_id
      WHERE a.status = 'done' AND (fm.id IS NOT NULL OR ?)
      ORDER BY fm.name NULLS LAST, a.created_at`,
    values.all,
  );
  console.log(`Credit policy v${policy.version}, as of ${asOf}: ${rows.length} fields\n`);
  const collectives = await collectivesOf(rows.map((r) => r.collective_id));
  const tally: Record<string, number> = {};
  for (const r of rows) {
    const bundle = json<SatelliteBundle>(r.bundle)!;
    const farmer = r.id ? farmerProfile(r, r.collective_id ? collectives.get(r.collective_id) : null) : TYPICAL_FARMER;
    const a = assess({ bundle, farmer, policy, asOf, crop: r.crop ?? undefined });
    const s = a.score;
    tally[s.decision] = (tally[s.decision] ?? 0) + 1;
    const name = (r.farm_name ?? `explorer ${r.analysis_id}`).slice(0, 34).padEnd(34);
    const last = r.decision ? `last application ${r.decision.toLowerCase()}` : "";
    console.log(`${name} ${String(s.score).padStart(3)} ${s.band} ${s.decision.padEnd(8)}${s.ghost ? " ghost" : "      "} ${s.cultivatedSeasons}/${s.seasonsConsidered} seasons  ${last}`);
  }
  console.log(`\n${Object.entries(tally).map(([k, n]) => `${k.toLowerCase()} ${n}`).join(", ")}`);
} catch (e) {
  console.error(e instanceof Error ? e.message : e);
  process.exitCode = 1;
} finally {
  await closeDb();
}
