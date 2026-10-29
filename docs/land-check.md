# Land check

The land check reads the same satellite evidence as a farm score, for lending backed by land instead of a crop: SME loans secured on a plot, mortgages and construction finance. It reports what a plot has been used for; it makes no decision. An officer still checks who owns the land, because satellites show how land is used, not whose it is.

Open it at `/explore?mode=land`, draw a plot, and the report appears beside the map. The engine code is `packages/engine/src/land.ts`; the API route is `GET /api/v1/analyses/{id}/land`.

## What it reports

| Finding | Evidence | Rule |
|---|---|---|
| Land use each year | Impact Observatory annual land cover, 10 m, 2017 on | The share of the plot in each class; the largest is the year's main use |
| Built up since | The same maps | The earliest year from which every later map shows at least 30% built area |
| Building going up | The same maps | Built area rose by at least 15 percentage points from the first map to the last |
| Farmed seasons | The season record from Sentinel-2 and Sentinel-1 | Rainy seasons classed as farmed, out of those the photos can read |
| Standing water | The season record | Rainy seasons in which a peak-season photo saw water on at least 20% of the plot, or radar VV fell to −18 dB or below, the return of open water (the season model's flood test) |
| Competing claims | Fields registered in SkyScore | The largest share of the plot inside one registered field; above 10% it is flagged, the same limit as field registration |

A year whose map returned no classes, which happens where the archive has a gap, is left out rather than shown as unknown land.

## Linking straight to a plot

`/explore?mode=land&plot=lng,lat;lng,lat;lng,lat;lng,lat` opens the explorer on that plot, so a demonstration can start on a field read in the last week without drawing it again. The corners are listed once, without repeating the first.

## Limits

- 10 m pixels see a plot's built share, not individual buildings; a single house on a large plot moves the share only a little.
- The yearly maps are machine-classified and sometimes call farmland rangeland. The farming finding comes from the season record, which is calibrated on real fields.
- Analyses read before 29 October 2026 stored only the crop share of each yearly map. The first land check of such an analysis reads the full maps once and stores them.
