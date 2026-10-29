# Credit model

The credit model turns a field's season record into a score, a recommendation and a loan offer. The code is in `packages/engine/src/score.ts` and `packages/engine/src/offer.ts`. Every threshold, weight, price and limit comes from the credit policy (`packages/engine/src/policy.ts`).

## Inputs

- The season results for the field (see [satellite-analysis.md](satellite-analysis.md)).
- The land-cover shares from ESA WorldCover and Impact Observatory.
- The farmer profile: BVN verification, agribusiness training, membership of a verified collective and the number of loans repaid on time.
- The credit policy.

## Score

The SkyScore runs from 0 to 100 and is the sum of six factors. It considers the last six complete seasons; seasons labelled `NO_DATA` are skipped.

| Factor | Points | Measure |
|---|---|---|
| Farming history | 30 | Share of seasons labelled cultivated, weighted by recency (1.0, 0.9, 0.8, 0.7, 0.6, 0.5, newest first). An uncertain season counts 0.4. The factor is reduced when fewer than three seasons are readable. |
| Crop vigour | 20 | Mean percentile of the field's peak NDVI against the surrounding 1.2 km, over cultivated seasons |
| Consistency | 10 | Coefficient of variation of peak NDVI across cultivated seasons |
| Climate resilience | 15 | Minus 5 for each flood season. Minus 3 for each drought season (rainfall 25% or more below the mean), unless the field was cultivated that season and beat at least half of its neighbourhood. |
| Land-cover agreement | 10 | WorldCover cropland share, plus up to 2 points from the Impact Observatory crop share |
| Farmer profile | 15 | 5 for a verified BVN, 5 for completed agribusiness training, 5 for membership of a verified collective or a loan repaid on time |

Each factor carries a written explanation. The result also lists strengths and concerns in plain language for the loan officer and the farmer, and a confidence level that is low when few clear seasons are available.

## Bands and recommendations

| Band | Score | Recommendation | Loan multiplier |
|---|---|---|---|
| A | 80 to 100 | Approve | 1.00 |
| B | 65 to 79 | Approve | 0.85 |
| C | 50 to 64 | Officer review | 0.60 |
| D | 35 to 49 | Decline | none |
| E | 0 to 34 | Decline | none |

## Ghost-farm rule

A field is flagged as a ghost farm when at least three seasons are readable, no more than one of them is cultivated, and WorldCover maps less than 25% of the field as cropland (or has no reading for it). The score is capped at 15 and the application is declined.

The rule targets applications for land that is not farmed: a plot in a town, woodland, or a field that has been idle for years.

## Review gates

An application that would otherwise be approved automatically is sent to a loan officer when any of these conditions holds:

| Gate | Condition | Reason |
|---|---|---|
| Land cover | WorldCover cropland below 20% | The land-cover maps disagree with the satellite record |
| History | Fewer than 3 cultivated seasons, or cultivated in fewer than half of the readable seasons | The record is too thin to approve without a person |
| KYC | BVN not verified | Identity must be confirmed before any disbursement |

The officer sees the reason for the referral, the full analysis and the offer, and approves or declines with a note.

One gate works the other way, on an application that would otherwise be declined:

| Gate | Condition | Reason |
|---|---|---|
| Cropland | Not a ghost farm, WorldCover cropland at 80% or more (`croplandGate.minCropShare`), and the record fails the history gate | The land-cover map calls the field farmland, but the satellites could not confirm a crop |

Standing water on a floodplain or in a paddy, or a peak season hidden by cloud, can keep a real crop out of the season record while the land-cover map still shows the field as farmland. In calibration, a floodplain rice field near Bida that WorldCover maps as 97% cropland scored 48, because no season showed a clear crop cycle. Such a field goes to an officer, and an agent checks it on the ground before the officer decides. A declined field that the record shows was farmed, or that the map doesn't call cropland, stays declined.

## Offer sizing

1. The season's crop is chosen on each application, so a field can be rotated (maize one season, soybean the next). A cereal can carry a legume companion (see below).
2. The crop's input package is priced per hectare from the policy.
3. The financed area is the field area multiplied by the band multiplier. A field below band C that the cropland gate sent to review is sized with band C's multiplier, so an officer who approves it approves a smaller loan.
4. The principal is held to the lower of two limits:
   - **the graduation ladder:** ₦500,000 for a first loan, ₦900,000 after one loan repaid on time, ₦1,500,000 after two or more;
   - **affordability:** the total repayable may take at most half (`maxRepaymentShare`) of the harvest's expected value at the price in the month the farmer sells to repay.
5. Quantities are rounded to whole bags or units. If rounding takes the principal over the limit, items are reduced until it fits. If even one unit of each input is more than the harvest can repay, there is no offer.
6. Interest is 6% flat for the season and the parametric insurance premium is 4%, both charged on the principal.
7. The due date is the planting date plus the crop's maturity period, 30 days for harvest and sale, and a 15-day grace period.

The offer reports the expected yield, the harvest's value in the sale month, the share of it the repayment takes, and the month in which the same harvest would fetch the most.

### Crop prices through the year

Farm-gate prices in northern Nigeria fall when the harvest comes in, because every farmer sells at once, and climb through the lean season until the next harvest. Each crop's policy entry has a monthly price index (January to December, as a share of the yearly average). By default it follows that pattern from the crop's harvest month: 78% of the average at harvest, rising to 122% about three months before the next harvest.

SkyScore values a harvest at the price in the month the farmer sells to repay, about a month after maturity, not at the yearly average. For a hectare of maize planted in June that is November, and the harvest is worth about ₦845,000. The same harvest stored and sold in July would fetch about ₦1.29 million (+52%). The offer shows both: the first sets the loan, and the second is the case for storage.

Loan officers keep prices current on the policy page; each change is versioned. Offers already made keep the prices they were made with.

### Companion crops

Northern smallholders often sow a legume between the rows of a cereal. Maize can carry cowpea, soybean or groundnut; sorghum can carry cowpea, groundnut or soybean; millet can carry cowpea or groundnut. Rice, grown in standing water, takes no companion.

- The companion is sown at half its normal density (`intercrop.companionShare`).
- The main crop then yields 90% of its sole-crop yield (`intercrop.mainYieldFactor`).
- The loan adds the companion's seed, and any of its inputs the main package doesn't already supply (the field is weeded and fertilised once).
- The harvest value counts both crops, so an intercrop usually repays more comfortably: maize with cowpea repays at 38% of its harvest, maize alone at 42%.
- Monitoring judges the main crop.

### Input packages

Reference prices for the 2026 season, from agro-dealer quotes in Kaduna, Niger and the FCT. Loan officers update them on the policy page.

| Crop | Tranche 1, per hectare | Tranche 2, per hectare | Total per hectare |
|---|---|---|---|
| Maize | ₦229,000: seed, NPK, herbicide | ₦90,000: urea | ₦319,000 |
| Rice | ₦244,000: seed, NPK, herbicide | ₦90,000: urea | ₦334,000 |
| Sorghum | ₦153,000: seed, NPK, herbicide | ₦45,000: urea | ₦198,000 |
| Soybean | ₦130,000: seed, SSP, inoculant | ₦16,000: insecticide | ₦146,000 |
| Millet | ₦88,000: seed, NPK | ₦45,000: urea | ₦133,000 |
| Groundnut | ₦152,000: seed, SSP, herbicide | ₦15,000: fungicide | ₦167,000 |
| Cowpea | ₦80,000: seed, SSP | ₦27,000: insecticide | ₦107,000 |

Tranche 1 is issued when the loan opens. Tranche 2 is released only after monitoring confirms that the crop has emerged (see [lending-and-monitoring.md](lending-and-monitoring.md)).

## Credit policy

The policy contains the season windows, photo quality limits, evidence points, score weights and bands, gates, loan multipliers, caps, pricing, voucher validity, monitoring thresholds and the crop definitions.

- Loan officers can view and edit the policy in the console (`/console/policy`) or with `PATCH /api/v1/policy`.
- Changes are validated before they are saved, and each save increments the policy version and is recorded in the audit trail.
- `POST /api/v1/policy/reset` restores the defaults from `packages/engine/src/policy.ts`.
- Officers can rescore an application under the current policy with `POST /api/v1/applications/{id}/rescore`.

## Calibration

The default thresholds were calibrated on 37 real fields (see [satellite-analysis.md](satellite-analysis.md#calibration)). The four long-history farms score in band A. The town and woodland controls are flagged as ghost farms. The bush near Zuma Rock greens up like a crop in some years; it is sent to officer review rather than approved automatically.

These thresholds come from a small sample and should be recalibrated against repayment outcomes. `npm run calibrate` re-scores every registered field under the live policy, so the effect of a change can be checked before it is saved.
