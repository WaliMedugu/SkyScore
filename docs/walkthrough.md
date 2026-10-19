# Walkthrough

A suggested order for presenting SkyScore in about five minutes, using the live system and its data.

## Before you start

- Check that the deployment answers: `/api/v1/health` reports `"database": "ok"`.
- Have three staff accounts ready: a loan officer for the console, an agro-dealer for the dealer counter, and a field agent for the field app. An administrator creates them on the console's **Staff** page.
- Install the field app on the agent's phone from `/skyscore-field.apk` (see [field-app.md](field-app.md)).
- Pick an application in the review queue and an approved offer that is waiting for the farmer's consent.

## Steps

| # | Where | What to show |
|---|---|---|
| 1 | `/` | The landing page. The halftone images are Sentinel-2 photos of a field near Zaria, from dry season to rainy season. The figures are read from the database. |
| 2 | `/explore` | Draw a field anywhere in Nigeria. Photos are read from the archive and appear as they arrive; the multi-year NDVI chart shows each rainy season, and the field gets a score, six explained factors and an offer for every crop. Then draw a box over a town: it scores 15 and is flagged as a ghost farm. |
| 3 | `/console`, as the officer | The loan book on a satellite map, coloured by crop health, with the portfolio figures from the ledger and the open alerts. Below it: women and men compared (loan per hectare shows the terms are equal), youth reach, and the farmers ready for next season with the limits they've earned. |
| 4 | **Applications** | Open the application in review, read why the model referred it, and approve it with a note. |
| 5 | The approved offer | On the phone, the agent captures the signed consent form's reference. In the console the officer sees the form waiting, chooses **Confirm and open the loan**, and the vouchers appear on the phone as QR codes. (With SMS configured, the farmer can also consent with a texted code.) |
| 6 | `/dealer`, as the dealer | Enter or scan the voucher and confirm the hand-over. The farmer gets an SMS, and the dealer's payment joins the bank's settlement queue. |
| 7 | **Settlement**, as the officer | The new payment instruction with the dealer's bank details. Choose **Paid**, enter the bank's reference and confirm: the ledger records the payment and the dealer sees it on their counter. |
| 8 | A loan in season | The season chart with the field's photos, the expected curve for a healthy crop and the alerts the daily run raised. **Check from space** runs the check again now. |
| 9 | Field app, as the agent | Register a farmer with consent, walk or tap the field boundary, and watch the analysis stream in before the score and the offer appear. |

## Points to make

- Every photo, radar pass and land-cover reading is real, read from the public satellite archives.
- Inputs, not cash: vouchers are redeemed at registered dealers, and the second tranche waits for evidence that the crop is in the ground.
- The bank stays in control of the money: SkyScore produces payment instructions and records repayments against the bank's own references.
- A satellite record works for farmers with no credit history, and every on-time repayment raises the next limit.
- Real farming, not a spreadsheet: fields are rotated, legumes are sown between cereals, and prices fall at harvest. Offers follow all three, and never take more than half of the harvest's value.
