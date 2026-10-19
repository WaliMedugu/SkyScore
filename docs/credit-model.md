# Credit model

The credit model turns a field's season record into a score, a recommendation and a loan offer. The code is in `packages/engine/src/score.ts` and `packages/engine/src/offer.ts`. Every threshold, weight, price and limit comes from the credit policy (`packages/engine/src/policy.ts`).

## Inputs

- The season results for the field (see [satellite-analysis.md](satellite-analysis.md)).
- The land-cover shares from ESA WorldCover and Impact Observatory.
- The farmer profile: BVN verification, agribusiness training, cooperative membership and the number of loans repaid on time.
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
| Farmer profile | 15 | 5 for a verified BVN, 5 for completed agribusiness training, 5 for cooperative membership or a loan repaid on time |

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

## Offer sizing

1. The crop's input package is priced per hectare from the policy.
2. The financed area is the field area multiplied by the band multiplier.
3. The principal is capped by the graduation ladder: ₦500,000 for a first loan, ₦900,000 after one loan repaid on time, and ₦1,500,000 after two or more.
4. Quantities are rounded to whole bags or units. If rounding takes the principal over the cap, items are reduced until it fits.
5. Interest is 6% flat for the season and the parametric insurance premium is 4%, both charged on the principal.
6. The due date is the planting date plus the crop's maturity period, 30 days for harvest and sale, and a 15-day grace period.

The offer also reports the expected yield and revenue, and the ratio of the total repayable amount to the expected revenue.

### Input packages

Sample prices for the 2026 season. In production, the bank and its dealers set prices.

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
