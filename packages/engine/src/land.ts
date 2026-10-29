// Land check: what a plot has been used for, year by year, for land-backed lending (SME, mortgage, construction).
// It reads a field analysis again: the yearly land-cover maps, the season record (farming and floods) and, from the
// API, how much of the plot is already registered as someone's field. It decides nothing; an officer does.
import type { SatelliteBundle, SeasonResult } from "./types.ts";
import { round } from "./util.ts";

export interface LandYear {
  year: number;
  /** Share of the plot in each land-cover class (Impact Observatory, 10 m). */
  classes: Record<string, number>;
  /** The class covering most of the plot. */
  main: string;
}

export interface LandFlag {
  kind: "built" | "building" | "farmed" | "flood" | "dry" | "overlap" | "nodata";
  level: "good" | "info" | "warn";
  text: string;
}

export interface LandReport {
  areaHa: number;
  /** Oldest first. */
  years: LandYear[];
  /** Main land use in the latest mapped year. */
  now: string | null;
  /** Built-up share in the latest mapped year. */
  builtShare: number | null;
  /** First year from which the plot stayed built up. */
  builtSince: number | null;
  farmedSeasons: number;
  readableSeasons: number;
  /** Rainy seasons with standing water seen on the plot. */
  floodYears: number[];
  /** Share of the plot inside fields already registered to farmers; null when not checked. */
  overlapShare: number | null;
  flags: LandFlag[];
  headline: string;
}

export interface LandCheckInput {
  bundle: SatelliteBundle;
  seasons: SeasonResult[];
  overlapShare?: number | null;
}

/** A plot counts as built on from this built-area share. */
export const BUILT_SHARE = 0.3;
/** A rise in built-area share at least this large counts as building going up. */
export const BUILDING_RISE = 0.15;
/** Overlap with registered fields above this share is a competing claim (the same limit as field registration). */
export const CLAIM_SHARE = 0.1;

const pct = (v: number) => `${Math.round(v * 100)}%`;

function listYears(ys: number[]): string {
  return ys.length < 2 ? String(ys[0] ?? "") : `${ys.slice(0, -1).join(", ")} and ${ys.at(-1)}`;
}

export function landCheck({ bundle, seasons, overlapShare = null }: LandCheckInput): LandReport {
  const byYear = bundle.landCover.ioClassesByYear ?? {};
  // A year whose map returned no classes (a gap in the archive) is left out rather than shown as unknown land.
  const years: LandYear[] = Object.keys(byYear)
    .filter((y) => Object.keys(byYear[y] ?? {}).length > 0)
    .map(Number)
    .sort((a, b) => a - b)
    .map((year) => {
      const classes = byYear[String(year)];
      return { year, classes, main: Object.entries(classes).sort((a, b) => b[1] - a[1])[0]?.[0] ?? "Unknown" };
    });
  const built = (y: LandYear) => y.classes["Built area"] ?? 0;
  const first = years.at(0);
  const last = years.at(-1);

  // Built since the earliest year from which every later map shows the plot built up.
  let builtSince: number | null = null;
  for (const y of [...years].reverse()) {
    if (built(y) < BUILT_SHARE) break;
    builtSince = y.year;
  }

  const readable = seasons.filter((s) => s.complete && s.label !== "NO_DATA");
  const farmed = readable.filter((s) => s.label === "CULTIVATED").length;
  const floodYears = seasons
    .filter((s) => s.flood)
    .map((s) => s.year)
    .sort((a, b) => a - b);
  const claimed = overlapShare !== null && overlapShare > CLAIM_SHARE;

  const flags: LandFlag[] = [];
  if (!first || !last) flags.push({ kind: "nodata", level: "warn", text: "No yearly land-cover maps cover this plot." });
  else if (builtSince !== null)
    flags.push({
      kind: "built",
      level: "info",
      text: `${builtSince === first.year ? `Built up in every yearly map since ${builtSince}` : `Built up since ${builtSince}`}: ${pct(built(last))} of the plot was built area in ${last.year}.`,
    });
  else if (built(last) - built(first) >= BUILDING_RISE)
    flags.push({ kind: "building", level: "info", text: `Building going up: built area rose from ${pct(built(first))} in ${first.year} to ${pct(built(last))} in ${last.year}.` });
  if (readable.length) flags.push({ kind: "farmed", level: "info", text: `Farmed in ${farmed} of ${readable.length} rainy seasons since ${readable[0].year}.` });
  if (floodYears.length)
    flags.push({ kind: "flood", level: floodYears.length >= 2 ? "warn" : "info", text: `Standing water seen in the rainy season of ${listYears(floodYears)}.` });
  else if (readable.length) flags.push({ kind: "dry", level: "good", text: `No standing water seen in ${readable.length} rainy seasons.` });
  if (overlapShare !== null)
    flags.push(
      claimed
        ? { kind: "overlap", level: "warn", text: `${pct(overlapShare)} of this plot lies inside a field already registered to a farmer.` }
        : { kind: "overlap", level: "good", text: "No registered field overlaps this plot." },
    );

  const lead =
    first && last && builtSince !== null
      ? builtSince === first.year
        ? `Built-up land in every map since ${builtSince}`
        : `Built-up land since ${builtSince}`
      : first && last && built(last) - built(first) >= BUILDING_RISE
        ? `Land being built on since ${first.year}`
        : readable.length && farmed / readable.length >= 0.5
          ? `Farmland, farmed in ${farmed} of ${readable.length} seasons`
          : first && last
            ? `Mostly ${last.main.toLowerCase()} since ${first.year}`
            : "No land-cover history for this plot";
  const parts = [lead];
  if (floodYears.length) parts.push(`standing water in ${floodYears.length} rainy season${floodYears.length > 1 ? "s" : ""}`);
  else if (readable.length) parts.push("no flooding seen");
  if (overlapShare !== null) parts.push(claimed ? "overlaps a registered field" : "no competing claims");

  return {
    areaHa: round(bundle.areaHa, 3),
    years,
    now: last?.main ?? null,
    builtShare: last ? round(built(last), 3) : null,
    builtSince,
    farmedSeasons: farmed,
    readableSeasons: readable.length,
    floodYears,
    overlapShare: overlapShare === null ? null : round(overlapShare, 3),
    flags,
    headline: `${parts.join(", ")}.`,
  };
}
