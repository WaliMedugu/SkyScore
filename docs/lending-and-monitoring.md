# Lending and monitoring

This document covers who borrows and what happens after a field is scored: collectives, land evidence, the application, the loan, vouchers, settlement, in-season monitoring, repayment and the ledger. The workflow code is in `apps/api/src/lending.ts`; the rules are in `packages/engine/src/loan.ts` and `packages/engine/src/monitor.ts`. Day-to-day procedures for staff are in [operations.md](operations.md).

## Collectives

Farmers don't borrow alone. A registered **collective** (a cooperative society, a farmers' association or an aggregator company) applies for its members and is the borrower of record on each application and loan (`apps/api/src/collectives.ts`). The rules and programmes behind this are in [policy-and-regulation.md](policy-and-regulation.md).

| Status | Meaning |
|---|---|
| `PENDING` | Registered in SkyScore. Its members can apply and be scored; no loan opens yet |
| `VERIFIED` | A loan officer checked its registration certificate. Members' loans can open |
| `SUSPENDED` | Its members can't apply until an officer reinstates it. Open loans carry on |

- A collective is verified by an officer other than the person who registered it, once its registrar, registration number, chair or secretary and, for a cooperative, its membership (at least `lending.collective.minMembers`, ten by default) are recorded. Changing a verified collective's name, kind or registration details returns it to `PENDING`.
- A farmer belongs to one collective at a time (`POST /farmers/{id}/collective`) and can't move while a loan through it is open. Moving clears the land attestations the old collective gave.
- **Joint responsibility.** While any loan of a collective is `DEFAULTED`, none of its members can apply, and no approved loan of theirs opens. The daily run texts the collective's chair and secretary when a member goes overdue. The collective can pay on the member's behalf (repayment channel `COLLECTIVE`); the ledger debits the collective's deposit account, and the payment doesn't raise the member's on-time count.
- A collective's members may owe at most `lending.collective.maxExposure` (₦50 million by default) across their open loans.

## Land evidence

Each field carries the evidence that its member may farm it (`land_records`), recorded by a field agent (`POST /farms/{id}/land`) and checked by a loan officer who didn't record it (`POST /farms/{id}/land/check`).

| Field | Rule |
|---|---|
| `tenure` | Certificate of Occupancy, customary right of occupancy, allocation letter (village or district head), family land letter, lease or rent agreement, or the collective's own land |
| `documentRef` | Required for a Certificate of Occupancy or a customary right |
| `validUntil` | Required for a lease, and must be in the future |
| `holderName` | The name on the document. When it isn't the farmer's, `holderRelation` and `holderConsent` (the holder's written consent) are required |
| `attestedBy` | The collective's chair or secretary, never the farmer themself |
| `boundaryWitness` | The neighbour or village head who walked the boundary with the agent |

Recording new evidence replaces the field's earlier record and raises a `LAND` alert for officers. A rejection needs the reason.

**Overlapping boundaries.** A new boundary is measured against every registered field nearby. Sharing more than `lending.maxFieldOverlap` (10% of the smaller field by default) is refused; when the other field is another farmer's, a `LAND_CLAIM` alert is raised on it.

## Applications

The farmer's collective applies for a registered field: an application is refused when the farmer isn't in a collective, the collective is suspended, the farmer has an overdue loan, or any member of the collective is in arrears. The application is scored as soon as its analysis finishes; the field app follows the analysis live with `POST /applications/stream`.

| Status | Meaning |
|---|---|
| `ANALYZING` | The satellite analysis is running |
| `APPROVED` | Approved by the model or by a loan officer, waiting for the farmer's consent |
| `REVIEW` | Waiting for a loan officer |
| `DECLINED` | Declined by the model or by a loan officer |
| `ACCEPTED` | The farmer accepted the offer and a loan was opened |
| `ERROR` | The analysis failed; an officer can rescore the application |

Loan officers approve or decline applications in review (`POST /applications/{id}/decision`, with a note) and can rescore an application under the current policy (`POST /applications/{id}/rescore`).

Each application names the season's crop (`crop`, default: the field's last crop), an optional planting month between April and August (rain-fed crops only), and an optional legume companion (`companionCrop`) for maize, sorghum or millet. The season defaults to the next planting of that crop, and may be up to two years ahead. The score is judged on the history available on 1 March of that season, or today if earlier.

A field with a loan that isn't closed, including one whose vouchers haven't been collected yet, can't be financed again until that loan is repaid.

### Before a loan opens

An approved offer becomes a loan only when every check holds. The application shows them as `readiness`, and the consent calls refuse with the reason until they do:

| Check | Holds when |
|---|---|
| `collective` | The collective that applied is verified |
| `standing` | None of its members is in arrears |
| `exposure` | With this loan, its members owe no more than the collective limit |
| `land` | The field's land evidence is verified |
| `lease` | A lease runs past the loan's due date |

### Consent and acceptance

A loan opens only with the farmer's recorded consent, in one of two ways:

- **By SMS.** The agent sends a consent code (`POST /applications/{id}/otp`). The farmer receives a six-digit code, valid for ten minutes, and gives it to the agent, who submits it (`POST /applications/{id}/accept`). The code is stored hashed and is masked in the SMS log.
- **On paper.** The farmer signs the loan consent form. A loan officer who has the form records its reference and the loan opens (`POST /applications/{id}/consent-form`, or `/accept-in-person`). A field agent who collects the form captures its reference with the same call; the form then waits for an officer, who checks it and opens the loan, or sends it back with a reason (`POST /applications/{id}/consent-form/return`). Whoever captured a form can't also confirm it. This is the route for farmers without a phone signal, and for farmers who have switched SMS off.

When the loan opens, a tranche 1 voucher is issued and a tranche 2 voucher is created on hold.

## Loan states

| State | Meaning | Next states |
|---|---|---|
| `OFFERED` | Offer made, not yet accepted | `ACCEPTED`, `DECLINED`, `EXPIRED` |
| `ACCEPTED` | Accepted, tranche 1 voucher issued | `ACTIVE`, `EXPIRED` |
| `ACTIVE` | Tranche 1 inputs delivered | `T2_RELEASED`, `T2_HELD`, `REPAID`, `DEFAULTED`, `RESTRUCTURED` |
| `T2_HELD` | Tranche 2 held because emergence was not confirmed | `T2_RELEASED`, `REPAID`, `DEFAULTED`, `RESTRUCTURED` |
| `T2_RELEASED` | Tranche 2 released | `REPAID`, `DEFAULTED`, `RESTRUCTURED` |
| `RESTRUCTURED` | Terms changed after a loss | `REPAID`, `DEFAULTED` |
| `DEFAULTED` | Balance outstanding after the due date | `REPAID` |
| `REPAID` | Closed | none |
| `DECLINED`, `EXPIRED` | Closed without disbursement | none |

Transitions are enforced by the engine. An invalid transition returns HTTP 409.

The due date is the crop's maturity date (planting plus days to maturity) plus 30 days to harvest and sell, plus a grace period of 15 days.

## Vouchers

- Codes have the form `SKY-XXXX-XXXX` and use an alphabet without 0, O, 1 or I, so they can be read aloud and typed without confusion. Each voucher is also shown as a QR code.
- Tranche 1 covers seed, fertiliser and herbicide. It is issued when the loan opens and is valid for 45 days.
- Tranche 2 covers top-dressing or crop protection. It is created on hold, and monitoring releases it when crop emergence is confirmed, with a new 45-day validity.
- A voucher on hold cannot be redeemed, a voucher can be redeemed only once, and an expired voucher cannot be redeemed. The daily run marks vouchers past their expiry date as `EXPIRED`; nothing was drawn for them, so the farmer owes nothing for that tranche.

Because inputs are delivered by dealers, no cash reaches the farmer and the loan cannot be diverted.

## Redemption and settlement

An agro-dealer redeems a voucher by scanning its QR code or entering its code (`POST /vouchers/{code}/redeem`). In one transaction:

1. The voucher is claimed; if two dealers scan the same code at once, only one succeeds.
2. The ledger records the loan drawn and the amount the bank owes the dealer. Redeeming tranche 1 also charges the season's interest and insurance premium.
3. A payment instruction (`DEALER_PAYOUT`, status `PENDING`) is created with the dealer's bank name, account number and account name.
4. The farmer is told by SMS that the inputs were handed over.

Bank staff pay the dealer from the bank's systems, singly or by uploading the CSV export, then mark each instruction `SETTLED` with the bank's transaction reference (`POST /settlement/payouts/{id}`). Settling posts the payment to the ledger. An instruction the bank could not pay is marked `FAILED` with a note, for example a wrong account number, and the dealer's bank details can then be corrected.

## In-season monitoring

Monitoring checks a loan's field as of a date, using only the data available on that date. The daily run checks every open loan each morning; staff can also check one loan at any time (`POST /loans/{id}/monitor`, or **Check from space** in the console).

Most rainy-season photos are cloudy, so the rules separate evidence that a crop is present from evidence that it is absent. Cloud alone never leads to a no-crop finding.

**Evidence of a crop** (any one is enough):

- a clear photo at least 0.15 NDVI above the bare field before planting;
- any photo at or above 0.45 NDVI, even one marked cloudy, because cloud and shadow only lower NDVI;
- a median radar VH at least 3 dB above the pre-season level on the same orbit track, from three weeks after planting.

**Evidence of absence**, from three weeks after the agreed planting date: at least two clear photos that show no crop, or at least three radar passes with a VH rise below 1.5 dB.

| Rule | Condition | Action |
|---|---|---|
| Green-up confirmed | Evidence of a crop, from week 4 after the agreed planting date | Release the tranche 2 voucher |
| No green-up | After week 7, evidence of absence and no evidence of a crop | Hold tranche 2, critical alert, SMS to the farmer, agent visit |
| Unverified | After week 7, no evidence either way | Warning and agent visit; tranche 2 stays held |
| Crop stress | From week 6, the last two clear readings are at least 0.15 below the expected NDVI of a healthy crop of that age, and the latest is under 30 days old | Warning and advisory SMS |
| Flood | A photo with at least 20% water and at most 50% cloud, or radar VV at or below -20 dB, or two consecutive passes at or below -18 dB. For paddy rice, only water covering at least 60% of the field from week 6 counts, and radar is not used. | Critical alert. The parametric insurance pays half of the principal (up to the outstanding balance) toward the loan, once per loan; the farmer is told by SMS, and a claim instruction is queued for collection from the insurer. |
| Harvest | From two weeks before maturity, NDVI has fallen at least 0.2 from the season's peak | Repayment reminder by SMS, with how to pay |
| No recent data | No usable reading for more than 30 days | Information alert |
| Overdue | A balance remains after the due date | Loan marked defaulted, alert and SMS |

Alerts close automatically when their condition clears, for example when a crop comes up after an unverified period, and open alerts are resolved when a loan is repaid.

**Planting date estimate.** When a clear photo that is not yet green is followed within 25 days by a green one, the planting date is estimated as three weeks before the first green photo, within 45 days before and 30 days after the agreed date. The crop's age for stress, flood and harvest rules is counted from this estimate.

**Expected NDVI.** A healthy crop is modelled per crop type: flat for two weeks after planting, a linear rise to the crop's peak NDVI at its peak week, a plateau, and a decline toward maturity.

**Imagery updates.** When the field's stored analysis is more than three days old, monitoring first fetches the newer photos and radar passes and adds them to it, so each check sees the latest imagery.

## Business dates

Business dates (voucher expiry, due dates, overdue checks, monitoring) follow the calendar in Africa/Lagos.

## Returning farmers

When a loan closes, the farmer appears on the console's "Ready for next season" list (`GET /portfolio/returning`) with the season they can apply for and the limit they have earned: one step up the graduation ladder for each loan repaid on time. A farmer whose loan went overdue is listed as owing and must repay first. The list also says what must be in place before the next loan opens: a collective, its verification, or the field's land evidence. Applying again reads the field's satellite record again, so each season adds to the farmer's history.

## Repayment

Each loan has a payment reference of the form `SKR-XXXX-XXXX`. Farmers pay into the bank's collection account (`COLLECTION_ACCOUNT_NO`), at a branch, by transfer or through an agent, quoting that reference. A collective can also pay for a member, from its own account. USSD option 2 and the harvest and overdue messages tell the farmer the account and the reference.

An officer records each payment against the bank's transaction or receipt reference (`POST /loans/{id}/repayments`). A bank reference can be recorded only once, so the same payment cannot be counted twice. Partial payments are accepted, and the farmer receives an SMS receipt. When the balance reaches zero the loan moves to `REPAID`; if it is repaid by the due date, the farmer's limit rises on the graduation ladder (see [credit-model.md](credit-model.md)).

## USSD

The USSD service, on the code the telecom operator issues (`SKYSCORE_USSD_CODE`), offers:

1. My loan: balance, due date and status
2. How to repay: the amount owed, the collection account and the loan's payment reference
3. Farm health: the latest monitoring result
4. My vouchers
5. Call me back: opens a callback task for the field team

When the farmer has set a four-digit USSD PIN, options 1 to 4 ask for it first.

The endpoint (`POST /api/v1/ussd`) accepts the Africa's Talking callback fields `sessionId`, `serviceCode`, `phoneNumber` and `text`, as form data or JSON, and replies in plain text starting with `CON` (continue) or `END`.

## Ledger

Every money movement is a balanced double-entry journal entry.

| Account | Meaning |
|---|---|
| `loan:{id}` | Amount the farmer owes on a loan |
| `dealer-payable:{id}` | Amount the bank owes a dealer for redeemed vouchers |
| `deposit:dealer:{id}` | Payments made to the dealer's bank account |
| `deposit:farmer:{id}` | Money received from the farmer |
| `income:interest` | Interest income |
| `reserve:insurance` | Insurance premiums held for claims |

| Entry | When | Effect |
|---|---|---|
| `VOUCHER_REDEEMED` | A dealer redeems a voucher | Loan drawn; the bank owes the dealer |
| `FEES_CHARGED` | Tranche 1 is redeemed | Interest and insurance premium added to the loan |
| `DEALER_PAID` | A dealer payment is settled | The dealer payable is cleared |
| `REPAYMENT` | A repayment is recorded | The loan balance falls |
| `INSURANCE_CLAIM` | A flood triggers the insurance | The reserve pays down the loan |

`GET /loans/{id}` returns the loan's journal, and the console shows it on the loan page.
