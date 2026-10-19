# Satellite analysis

This document describes how SkyScore builds a season-by-season farming record for a field from public satellite data. The code is in `packages/satellite` (data collection) and `packages/engine/src/seasons.ts` (season model).

## Data sources

| Source | Collection | Resolution | Used for |
|---|---|---|---|
| Sentinel-2 Level-2A | `sentinel-2-l2a` | 10 m | NDVI (vegetation greenness), cloud and water fractions over the field |
| Sentinel-1 Radiometric Terrain Corrected | `sentinel-1-rtc` | 10 m | VV and VH backscatter, which cloud does not block |
| ESA WorldCover 2021 | `esa-worldcover` | 10 m | Share of the field mapped as cropland |
| Impact Observatory annual land use and land cover | `io-lulc-annual-v02` | 10 m | Share of the field mapped as crops, per year |
| NASA POWER | Monthly point data | about 50 km | Monthly rainfall |

Imagery is read through the Microsoft Planetary Computer. STAC search finds the scenes that cover a field, and the titiler statistics endpoint computes values over the field polygon without downloading whole images. One statistics request per optical scene returns:

- NDVI statistics, `(B08 - B04) / (B08 + B04)`;
- the cloud fraction, from Scene Classification classes 3, 8, 9 and 10 (cloud shadow, medium and high probability cloud, thin cirrus);
- the water fraction, from Scene Classification class 6.

Radar passes are converted to decibels, and the radar vegetation index is computed as RVI = 4·VH / (VV + VH).

Since processing baseline 04.00 (25 January 2022), Sentinel-2 L2A reflectances include an offset of 1000. The client removes it before computing NDVI, so values from before and after 2022 can be compared.

## Scene selection

| Data | Period | Selection |
|---|---|---|
| Optical, history | 1 January of the first season year (default 2018) to the analysis date | Scenes with less than 80% cloud cover |
| Optical, monitoring seasons | 1 April of the year before the analysis date, to the analysis date | Every scene with less than 99% cloud cover |
| Radar, monitoring seasons | February to November | Every pass on the main orbit track |
| Radar, older seasons | March to October | One pass per month on the main orbit track |

The main orbit track is the track with the most passes over the field that year. Using one track keeps radar readings comparable, because backscatter depends on the viewing geometry.

A photo counts as clear when the field's own cloud fraction is at most 15% and at least 60% of its pixels are valid.

### Equal photo budget for history

Seasons with more photos tend to show higher peaks, because there are more chances to catch the maximum. To compare seasons fairly, the history model takes the same number of clear photos every year: the two clearest per month from May to October, and one per month in the rest of the year, at least eight days apart.

Monitoring uses every photo, including cloudy ones. Cloud and shadow only lower NDVI, so a high reading through cloud still shows a crop.

## Season model

SkyScore models one rainy season per year, which matches the growing calendar in northern Nigeria and the Middle Belt. For each season year Y, the credit policy defines these windows:

| Window | Dates | Expected state |
|---|---|---|
| Dry | 1 January to 31 March | Off-season baseline |
| Pre-season | 1 March to 20 June | Land cleared and bare |
| Peak | 1 July to 31 October | Crop at full canopy |
| Post-season | 1 November to 31 January of Y+1 | Harvested |

A season is complete once the analysis date is past the end of its post-season window. Only complete seasons count toward the score.

| Measure | Definition |
|---|---|
| `preMin` | 25th percentile NDVI in the pre-season window (the dry window if the pre-season has no clear photos) |
| `peak`, `peakDate` | Highest NDVI in the peak window, and its date |
| `postMin` | 25th percentile NDVI in the post-season window |
| `amplitude` | `peak - preMin` |
| `senescence` | `peak - postMin` |
| `homogeneity` | Standard deviation of NDVI across the field on the peak photo. Cultivated fields are uniform; bush is patchy. |
| `greenupDate` | First photo between 1 May and 30 September whose NDVI is at least halfway from `preMin` to `peak` |
| `radarRise` | Highest monthly median RVI in the peak window, minus the lowest between 1 March and 30 June |
| `flood` | A peak-window photo with at least 20% water, or a monthly median VV at or below -18 dB in the peak window |
| `rainfallAnomaly` | May to October rainfall relative to the mean over all years read |

A season is labelled `NO_DATA` when it has fewer than three clear photos across the pre-season, peak and post-season windows, or lacks either a baseline (pre-season or dry) or a peak or post-season photo. When cloud hides the whole peak window, the radar rise stands in for the optical peak.

## Cultivation evidence

Each readable season receives an evidence score between 0 and 1 from a points table. For each signal, the first threshold reached gives the points. All values are part of the credit policy (`evidence` in `packages/engine/src/policy.ts`).

| Signal | Thresholds | Points |
|---|---|---|
| Amplitude, at least | 0.35 / 0.25 / 0.15 | 0.30 / 0.18 / 0.06 |
| Pre-season minimum, at most | 0.22 / 0.27 | 0.15 / 0.07 |
| Peak, at least | 0.60 / 0.50 / 0.40 | 0.20 / 0.12 / 0.04 |
| Senescence, at least | 0.30 / 0.20 | 0.15 / 0.08 |
| Homogeneity, at most | 0.12 / 0.16 | 0.10 / 0.05 |
| Radar rise, at least (when the optical peak is missing) | 0.15 / 0.08 | 0.18 / 0.10 |
| Green-up on or after 20 June | | +0.05 |
| Green-up before 1 June | | -0.10 |
| Pre-season minimum above 0.30 (land not cleared) | | -0.20 |
| Post-season minimum above 0.40 (no harvest) | | -0.15 |
| Median dry-season NDVI of 0.30 or more (woodland) | | -0.35 |
| Highest NDVI of the year below 0.30 (buildings, rock, bare land) | | -0.40 |

The total is divided by the highest attainable total (0.95) and limited to the range 0 to 1. A season is labelled `CULTIVATED` at 0.65 or more, `NOT_CULTIVATED` below 0.35, and `UNCERTAIN` in between. Each label carries the reasons that produced it.

## Neighbourhood comparison

For each season, the peak photo is also summarised over a 1.2 km square around the field. The field's peak NDVI is ranked against the pixel distribution in that square. The resulting percentile measures how the crop compares with the surrounding land in the same season and weather, and feeds the crop vigour factor of the score.

## Reliability and caching

The Planetary Computer connection can drop intermittently. By default, the HTTP client (`packages/satellite/src/http.ts`) uses:

- a 25-second timeout per request;
- up to four retries with exponential backoff for rate limits and server errors (client errors are not retried);
- at most six concurrent requests;
- a response cache: the `http_cache` table in the database, shared by every server instance, or one file per response in `data/cache/http` for the command-line tools. Archive responses for past dates do not change, so they are kept.

The API allows eight concurrent requests; the command-line tools allow ten, with six retries.

Time-lapse frames are rendered by the Planetary Computer once, at 256 × 256 pixels, and kept in the same cache, so a frame is fetched from the archive only the first time any client asks for it.

## Calibration

The default thresholds were set on 37 real fields in Kaduna, Niger and the FCT:

| Group | Fields | Purpose |
|---|---|---|
| Long-history farms | 4: Zaria, Kachia, Bida, Kuje | Farms with a crop in every season since 2018 |
| Controls | 3: Gwagwalada town, Kagoro woodland, bush near Zuma Rock | Non-farm land for the ghost-farm rule |
| Farm clusters | 30, in four clusters (Zaria 10, Kachia 8, Kuje 7, Bida 5) | Ordinary smallholder fields of mixed quality |

Once a season of repayments exists, `npm run calibrate` re-scores every registered field under the live policy, to check a proposed change against real outcomes (see [operations.md](operations.md#credit-policy)).
