# Product decisions

The questions a bank, a regulator or a farmer would ask about SkyScore, and what the product does about each. Every rule here is enforced in code; the links point to where.

## Who gets credit

**Does the score treat women and men differently?**
No. Gender and age are never inputs to the score or the offer (`packages/engine/src/score.ts`, `offer.ts`). The score reads the field's farming record, the land cover, the rainfall and the farmer's training, cooperative membership, BVN check and repayment history.

**Then how does the bank know whether women are served fairly?**
The console's overview shows women and men side by side (`GET /portfolio/summary`, `lens`): approval rate, number and average size of loans, average field size, loan per hectare, repayment rate and on-time rate. Women farmers in Nigeria tend to farm smaller plots, so their loans are smaller even when the terms are identical. The loan-per-hectare figure shows whether a gap comes from field size, which is expected, or from the terms, which would be a problem. The console says which in a plain sentence.

**What about young farmers?**
InnovateX Track A is about credit for youth. The same view shows the share of farmers and borrowers aged 35 or under (Nigeria's youth policy definition). Age isn't scored either.

## The field and the crop

**Can a field grow a different crop next season?**
Yes. The crop belongs to the application, not to the field. Farmers rotate cereals with legumes to restore the soil, and the loan follows the crop they actually plant. The map shows each field's current crop, and every earlier application keeps the crop it was made for.

**Can two crops share a field?**
Yes, the way northern farmers actually do it: a legume (cowpea, soybean or groundnut) sown between the rows of maize, sorghum or millet. The loan adds the legume's seed, and the harvest value counts both crops. Paddy rice takes no companion. See [credit-model.md](credit-model.md#companion-crops).

**Can a field back two loans?**
Not at once. A field with a loan that isn't closed, including one whose inputs haven't been collected yet, can't be financed again until that loan is repaid. A boundary that overlaps another farmer's registered field is refused at mapping.

**What about dry-season irrigated farming?**
Not yet. The evidence model is calibrated on rain-fed crops, and irrigated plots look different from space. Applications must be planted between April and August; financing dry-season plots needs its own calibration first, rather than being scored on the wrong model.

## Prices and repayment

**Crop prices swing through the year and from year to year. Which price does the offer use?**
The price in the month the farmer sells to repay, not the yearly average. Each crop has a monthly price index, lowest at harvest and highest in the lean season. Officers keep both the index and the average up to date as markets and inflation move; every change is a new policy version. See [credit-model.md](credit-model.md#crop-prices-through-the-year).

**Could a loan be more than the harvest can repay?**
No. Repayment may take at most half of the harvest's value at harvest-time prices. When crop prices fall, offers shrink automatically instead of over-lending.

**Why is repayment due soon after harvest, when prices are lowest?**
Because that's when farmers have cash, and a long tenor raises the risk of the harvest being spent or lost in storage. The offer shows what storing the harvest would earn (for maize, about 52% more by July). That's the case for a warehouse-receipt product, which a bank could add with a later due date for farmers who store in a certified warehouse.

## Consent and control

**How does a farmer consent without a phone signal, or without SMS?**
Two ways. A six-digit code is sent by SMS and read back to the agent. Or the farmer signs the paper consent form, and the agent captures its reference. A paper form doesn't open the loan by itself: a loan officer checks it and confirms it, or sends it back. Whoever captures a form can never also confirm it (maker–checker).

**Can a farmer stop the text messages?**
Yes. SMS can be switched off per farmer. Messages to them are then logged as not sent, and consent is taken on paper.

**Who can do what?**
Agents register farmers and fields and capture consent. Officers decide reviews, confirm consent forms, record repayments, settle payments, manage dealers and the credit policy. Dealers redeem vouchers. Administrators manage staff accounts. Every action is in the audit trail.

## Money

**Does SkyScore move money?**
No, and deliberately. The bank's own systems move money; SkyScore keeps the ledger of what is owed and paid. A dealer's payment is an instruction the bank settles with its own reference, and a farmer's repayment is recorded against the bank's reference, which can be recorded only once. That keeps SkyScore out of the payment rails a bank already controls and audits.

**What happens if a voucher is never collected?**
It expires after 45 days. Nothing was drawn on it, so the farmer owes nothing for that tranche.

## After the loan

**What happens after a farmer repays?**
They appear on the console's "Ready for next season" list with the next limit they have earned. A loan repaid on time raises the limit one step up the graduation ladder. A farmer whose loan went overdue must repay it before borrowing again. When they reapply, the field's satellite record is read again, so each season adds to their history.

**Is the crop watched only while a loan is open?**
The daily run checks every open loan. A repaid farmer's field is read again when they reapply, which brings in every photo since the last loan.

## What the pilot data is

The fields and every satellite reading behind them are real. The farmers, dealers and their phone numbers in the pilot book are not real customers. That's why imported farmers have SMS switched off, and why their BVN records hold no fingerprint that could block a real person from registering.
