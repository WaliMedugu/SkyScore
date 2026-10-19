# Walkthrough

A suggested order for presenting SkyScore in about five minutes, using the live system and its data.

## Before you start

- Check that the deployment answers: `/api/v1/health` reports `"database": "ok"`.
- Have three staff accounts ready: a loan officer and a field agent for the console, and an agro-dealer for the dealer counter. An administrator creates them on the console's **Staff** page.
- Pick an application in the review queue and an approved offer that is waiting for the farmer's consent.
- The pilot's cooperatives are awaiting verification and their fields have no land evidence yet, so their members' new loans can't open: that is the rule working. To show a loan opening end to end, verify a collective from its real certificate and record the field's real land document first.

## Steps

| # | Where | What to show |
|---|---|---|
| 1 | `/` | The landing page. The halftone images are Sentinel-2 photos of a field near Zaria, from dry season to rainy season. The figures are read from the database. |
| 2 | `/explore` | Draw a field anywhere in Nigeria. Photos are read from the archive and appear as they arrive; the multi-year NDVI chart shows each rainy season, and the field gets a score, six explained factors and an offer for every crop. Then draw a box over a town: it scores 15 and is flagged as a ghost farm. |
| 3 | `/console`, as the officer | The loan book on a satellite map, coloured by crop health, with the portfolio figures from the ledger and the open alerts. Below it: women and men compared (loan per hectare shows the terms are equal), youth reach, and the farmers ready for next season with the limits they've earned. |
| 4 | **Collectives** | Farmers borrow through their collective, never alone. Open a collective: its registration, its executives, its members, what they owe, and its on-time record. A member in arrears holds back every member's next loan. |
| 5 | A member's farmer page | Each field's land evidence: the document, the name on it, the chair's attestation and the boundary witness, waiting for an officer, who verifies it. Mapping a boundary over someone else's field is refused and flagged. |
| 6 | **Applications** | Open the application in review, read why the model referred it, and approve it with a note. The checklist shows what must hold before the loan opens: collective verified, no arrears, within its limit, land evidence checked. |
| 7 | The approved offer | Signed in as the agent, capture the signed consent form's reference on the application. Signed in as the officer, the form is waiting: choose **Confirm and open the loan**, and the vouchers appear as QR codes. (With SMS configured, the farmer can also consent with a texted code.) |
| 8 | `/dealer`, as the dealer | Enter or scan the voucher and confirm the hand-over. The farmer gets an SMS, and the dealer's payment joins the bank's settlement queue. |
| 9 | **Settlement**, as the officer | The new payment instruction with the dealer's bank details. Choose **Paid**, enter the bank's reference and confirm: the ledger records the payment and the dealer sees it on their counter. |
| 10 | A loan in season | The season chart with the field's photos, the expected curve for a healthy crop and the alerts the daily run raised. **Check from space** runs the check again now. |
| 11 | **Farmers**, as the agent | Register a farmer into their collective with consent, draw the field on the satellite map, and apply: the field is read from space and scored while you watch. |

## Points to make

- Farmers borrow through registered collectives, as Nigerian agricultural credit now requires: the Bank of Agriculture reported over 70% of its loans in default after lending to individuals, and now lends only through cooperatives and aggregators.
- The land is proven three ways: the satellite record shows it is farmed, the collective and a boundary witness vouch for who farms it, and an officer checks the paper. Two claims on one field are caught.
- Every photo, radar pass and land-cover reading is real, read from the public satellite archives.
- Inputs, not cash: vouchers are redeemed at registered dealers, and the second tranche waits for evidence that the crop is in the ground.
- The bank stays in control of the money: SkyScore produces payment instructions and records repayments against the bank's own references.
- A satellite record works for farmers with no credit history, and every on-time repayment raises the next limit.
- Real farming, not a spreadsheet: fields are rotated, legumes are sown between cereals, and prices fall at harvest. Offers follow all three, and never take more than half of the harvest's value.
