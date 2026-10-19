# Operations

Day-to-day procedures for the people who run SkyScore: administrators, loan officers and the bank's operations staff. The rules behind each step are in [lending-and-monitoring.md](lending-and-monitoring.md).

## Staff accounts

| Role | Can |
|---|---|
| Field agent | Register farmers and fields, create applications, send consent codes, see the book |
| Loan officer | Everything an agent can, plus decide applications in review, record paper consent, record repayments, settle payments, manage dealers and the credit policy |
| Agro-dealer | Look up and redeem vouchers, see the shop's redemptions and payments |
| Administrator | Everything, plus staff accounts |

### Creating an account

An administrator opens **Staff** in the console, chooses **Add a staff member**, enters the person's name, email address and role, and chooses **Create account**. A dealer account must be linked to a registered agro-dealer. The console shows a one-time password once: hand it over in person or by phone, never by email together with the address.

At first sign-in the person must choose their own password before they can continue. For the first administrator of a new installation, use the command line instead (see [deployment.md](deployment.md#first-administrator)).

### Forgotten passwords and leavers

- **Forgotten password.** The person can use **Forgot password** on the sign-in page, which emails a reset link. Alternatively an administrator chooses **New password** on the Staff page to issue a new one-time password.
- **Role change.** An administrator edits the account on the Staff page. Administrators cannot change their own role.
- **Leaver.** An administrator chooses **Deactivate**. A deactivated account can't sign in or use an existing session, and its history stays in the audit trail. Accounts are never deleted; **Reactivate** restores access.

## The daily run

Every morning at 06:00 (Nigeria), the daily run:

1. checks open loans from space, stalest first, within a four-minute budget (up to 500 loans; a larger book is covered over consecutive days);
2. acts on what it sees: releases tranche 2 vouchers, raises and clears alerts, files flood insurance claims and sends the matching SMS messages;
3. marks loans still owing after their due date as defaulted, with an alert and an SMS;
4. expires vouchers that were not collected before their expiry date.

Each run is recorded in **Activity** as `DAILY_CHECKS`, with the number of loans checked, defaulted and vouchers expired. To run it by hand:

```bash
curl -H "Authorization: Bearer <CRON_SECRET>" https://<your-domain>/api/v1/cron/daily
```

## Alerts

**Alerts** lists what needs attention: no green-up, unverified crops, crop stress, floods, harvests, missing imagery, overdue loans and farmers who asked to be called back from USSD. Acknowledge an alert when someone has picked it up. Alerts close automatically when their condition clears.

## Consent forms

When a field agent captures a farmer's signed paper consent form, it waits for a loan officer. Officers see it as a "Consent form to confirm" alert, and under **Applications**, **Consent forms to confirm**. On the application, check the paper form against the farmer and the offer, then choose **Confirm and open the loan**; or choose **Send back** with the reason, and the agent captures it again. Whoever captured a form can't confirm it.

## Settlement

The bank pays agro-dealers for the inputs they hand over. SkyScore does not move money; it keeps the list of what is owed and records what was paid.

1. Open **Settlement** in the console. Pending instructions show the dealer, the bank account, the amount and the voucher.
2. Pay the dealers from the bank's systems. **Export CSV** downloads the pending instructions for a bulk-payment upload.
3. For each payment made, choose **Paid**, enter the bank's transaction reference and choose **Confirm paid**. The ledger records the payment, and the dealer sees it on their counter.
4. If a payment is rejected, choose **Failed**, enter the reason and choose **Mark failed**. Correct the dealer's bank details under **Agro-dealers** and pay again through the bank.

Flood insurance claims appear in the same list. Mark a claim paid when the insurer's payment has arrived.

Dealers' bank details are entered when the dealer is registered and can be changed under **Agro-dealers**. A deactivated dealer can't redeem vouchers.

## Repayments

Farmers pay into the collection account, quoting their loan's payment reference (`SKR-XXXX-XXXX`), which USSD and the reminder messages tell them. Payments arrive through the bank, so an officer records each one in SkyScore:

1. Find the loan by the farmer's name or the reference.
2. On the loan page, choose **Record repayment** and enter the amount, the channel (branch, transfer or agent) and the bank's transaction or receipt reference.
3. The farmer receives an SMS receipt with the remaining balance. A full repayment closes the loan; an on-time one raises the farmer's next limit.

A bank reference can be recorded once only, so the same payment cannot be counted twice.

## Next season

The overview's **Ready for next season** list shows every farmer whose last loan has closed, with the limit they have earned and whether they have applied. Agents visit them before planting. On the farmer's page, **Apply for next season** starts the application with this season's crop and any companion crop; in the field app, the agent picks the field the farmer already has.

## Who we lend to

The overview compares women and men: approval rate, loan count and size, field size, loan per hectare, and repayment and on-time rates, with the youth share of borrowers. Gender and age are never part of the score. The figures show whether a gap in loan size comes from field size, which is expected, or from the terms, which would be a problem to fix.

## SMS

Every message SkyScore sends is listed in the **SMS log** with its delivery status and any provider error. One-time codes are masked.

A farmer who does not want text messages can be switched off on their farmer page (**Switch SMS off**). Their messages are then logged as not sent, and their consent to a loan is taken on a signed paper form, which an officer records with **Record signed consent form** on the application.

If no SMS provider is configured, notifications are logged as not sent and consent codes can't be sent; use paper consent until the provider is set up.

## BVN checks

A BVN entered at registration is checked against the farmer's name with Dojah. If the check service is not configured or does not answer, the farmer is registered with the BVN unverified, and an agent or officer can run **Verify BVN** later from the farmer page. An unverified BVN sends the application to review.

## Credit policy

Loan officers change the policy under **Credit policy**: score weights and bands, review gates, loan caps, pricing and the monitoring thresholds. **Save policy** validates the change and stores it as a new version, and **Reset to defaults** restores the calibrated defaults as a new version. Every version is kept.

A changed policy applies to new applications. To see what a change would do to the fields already on file, run the calibration report, which re-scores every registered field under the live policy with its farmer's own profile:

```bash
npm run calibrate
```

To apply a new policy to a specific application in review, choose **Re-score** on it.

## Audit trail

**Activity** lists every recorded action: registrations, mappings, applications, decisions, consent, redemptions, settlements, repayments, alerts, staff changes and policy changes, with who did it and when. Each farmer, loan and dealer page shows its own history.
