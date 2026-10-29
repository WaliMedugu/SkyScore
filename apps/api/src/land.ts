// Land check of a stored analysis: land use each year, building, floods and competing claims (docs/land-check.md).
import { areaHa, assess, bbox, landCheck, overlapHa, polygonKey, type Polygon, type SatelliteBundle } from "@skyscore/engine";
import { ioLandUse } from "@skyscore/satellite";
import { NO_FARMER, analysisRow } from "./analysis.ts";
import { all, businessDate, json, run } from "./db.ts";
import { getPolicy } from "./policy.ts";
import { http } from "./satellite.ts";

/** The largest share of the plot that lies inside one registered field (0 when none touches it). */
async function registeredShare(polygon: Polygon): Promise<number> {
  const [x0, y0, x1, y1] = bbox(polygon);
  // Fields are stored by their centre; a neighbour up to ~1 km past the plot's edge could still reach into it.
  const near = await all<{ polygon: unknown; polygon_key: string; area_ha: number }>(
    "SELECT polygon, polygon_key, area_ha FROM farms WHERE lng BETWEEN ? AND ? AND lat BETWEEN ? AND ?",
    x0 - 0.01,
    x1 + 0.01,
    y0 - 0.01,
    y1 + 0.01,
  );
  const area = areaHa(polygon);
  const key = polygonKey(polygon);
  let best = 0;
  for (const f of near) {
    const shared = f.polygon_key === key ? Math.min(area, f.area_ha) : overlapHa(polygon, json<Polygon>(f.polygon)!);
    best = Math.max(best, shared / Math.max(1e-9, area));
  }
  return Math.min(1, best);
}

export async function landReport(analysisId: string) {
  const row = await analysisRow(analysisId);
  let bundle = row?.status === "done" ? json<SatelliteBundle>(row.bundle) : null;
  if (!bundle) return null;
  // Analyses read before the land check kept only the crop share of each yearly map: read every class once and keep it.
  if (!bundle.landCover.ioClassesByYear) {
    try {
      const io = await ioLandUse(http, bundle.polygon);
      bundle = { ...bundle, landCover: { ...bundle.landCover, ioClassesByYear: io.classes } };
      await run("UPDATE analyses SET bundle = ? WHERE id = ?", JSON.stringify(bundle), analysisId);
    } catch {
      /* the report says the maps are missing */
    }
  }
  const seasons = assess({ bundle, farmer: NO_FARMER, policy: getPolicy(), asOf: businessDate() }).seasons;
  const overlapShare = await registeredShare(bundle.polygon).catch(() => null);
  return { analysisId, ...landCheck({ bundle, seasons, overlapShare }) };
}
