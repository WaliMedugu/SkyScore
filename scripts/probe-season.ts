// Print one field's full in-season record: every Sentinel-2 photo, and every Sentinel-1 pass by orbit track.
// Usage: npm run probe -w @skyscore/scripts -- <lng> <lat> [sideMetres=100] [year]
import { s1Reading, s2Reading, stacSearch } from "@skyscore/satellite";
import { http, square } from "./lib.ts";

const [lng, lat, side = "100", y] = process.argv.slice(2);
if (!lng || !lat) {
  console.error("Usage: npm run probe -w @skyscore/scripts -- <lng> <lat> [sideMetres=100] [year]");
  process.exit(1);
}
const year = Number(y ?? new Date().getFullYear());
const polygon = square([Number(lng), Number(lat)], Number(side));
const from = `${year}-04-01`;
const to = `${year}-11-30`;

const s1 = await stacSearch(http, "sentinel-1-rtc", polygon, from, to);
const tracks = new Map<string, typeof s1>();
for (const s of s1) tracks.set(s.orbit ?? "?", [...(tracks.get(s.orbit ?? "?") ?? []), s]);
console.log(`■ ${lng},${lat} (${side} m square) ${year}: ${s1.length} radar passes on ${tracks.size} tracks`);
for (const [orbit, list] of [...tracks].sort((a, b) => b[1].length - a[1].length)) {
  const rows = await Promise.all(list.map((s) => s1Reading(http, s, polygon).catch(() => null)));
  const line = rows
    .filter((r): r is NonNullable<typeof r> => !!r)
    .sort((a, b) => a.date.localeCompare(b.date))
    .map((r) => `${r.date.slice(5)}:${r.rvi.toFixed(2)}/${r.vhDb.toFixed(1)}`)
    .join(" ");
  console.log(`  ${orbit.padEnd(14)} ${list.length} passes  rvi/vhDb: ${line}`);
}

const s2 = await stacSearch(http, "sentinel-2-l2a", polygon, from, to, { "eo:cloud_cover": { lt: 95 } });
const byDate = new Map(s2.map((s) => [s.date, s]));
const reads = await Promise.all([...byDate.values()].map((s) => s2Reading(http, s, polygon).catch(() => null)));
const opt = reads.filter((r): r is NonNullable<typeof r> => !!r).sort((a, b) => a.date.localeCompare(b.date));
console.log(`  optical: ${opt.length} photos`);
console.log(`  ${opt.map((o) => `${o.date.slice(5)}:${o.ndvi.toFixed(2)}${o.cloud > 0.15 ? `(c${Math.round(o.cloud * 100)})` : ""}`).join(" ")}`);
console.log(http.stats);
