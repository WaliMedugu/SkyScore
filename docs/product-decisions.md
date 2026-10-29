# Product decisions

The questions a bank, a regulator or a farmer would ask about SkyScore, and what the product does about each. Every rule here is enforced in code; the links point to where. The lending rules and programmes behind these answers, with sources, are in [policy-and-regulation.md](policy-and-regulation.md).

## Who borrows

**Can a farmer borrow on their own?**
No. Nigerian agricultural credit reaches smallholders through groups: the CBN's Anchor Borrowers' Programme required farmers to belong to a farmers' group, commodity association or anchor, and the Bank of Agriculture now lends only through registered cooperatives and aggregation companies after lending to individuals left more than 70% of its loans in default. In SkyScore a registered **collective** (a cooperative society, a farmers' association or an aggregator company) applies for its members and is the borrower of record on every application and loan. An application for a farmer who isn't in a collective is refused (`apps/api/src/collectives.ts`, `assertCanApply`).

**How does the bank know the collective is real?**
A loan officer checks its registration certificate (who registered it, the number and date, its chair or secretary and, for a cooperative, at least the ten members the Co-operative Societies Act requires) and verifies it in the console. Whoever registered the collective in SkyScore can't verify it. Members can apply and be scored before then, but no loan opens until it is verified. Changing a verified collective's name or registration details sends it back for checking.

**What if one member doesn't pay?**
The whole collective waits. When any member's loan goes overdue, no member of that collective can take a new loan until it is cleared, and the collective's chair and secretary are told by SMS. The collective can pay on the member's behalf; the ledger records that the collective paid, and it doesn't count as the member repaying on time. This is the shared responsibility that makes group lending work: a member's neighbours have a reason to help them repay.

**Is there a limit per collective?**
Yes. A collective's members may owe at most ₦50 million at once, NIRSAL's single-obligor limit for cooperatives. It is part of the credit policy.

## Is the land theirs?

**Satellites show a field is farmed. How do you know who farms it?**
Every field carries land evidence, recorded by the field agent and checked by a loan officer before any loan on it opens (`captureLand`, `checkLand`):

- the document: a Certificate of Occupancy, a customary right of occupancy from the local government, an allocation letter from the village or district head, a family land letter, a lease or rent agreement, or land the collective allocated. Certificates carry their number and leases their end date, which must fall after the loan's due date;
- the name on it, and, when that isn't the farmer, the holder's written consent to the farmer using the field for the loan;
- the attestation of the collective's chair or secretary that this member farms this field. No executive can vouch for their own field;
- the neighbour or village head who walked the boundary with the agent.

The officer who checks it can't be the one who recorded it, and a rejection says what to put right.

**Most smallholders have no title. Doesn't that exclude them?**
It would, which is why a title isn't required. Under 5% of land in Nigeria is formally titled, and a quarter of smallholders farm under customary law with no document at all. SkyScore accepts the evidence that rural land actually carries (the local government's customary right, the village head's allocation, the family head's letter, a lease), backed by the collective and a boundary witness.

**What about women farming their husband's or family's land?**
They can borrow on it. Women hold under 10% of land in Nigeria, so a rule demanding a title in the borrower's own name would shut most of them out. When the document is in a husband's, father's or family head's name, that person consents in writing to the woman farming the field with the loan.

**What if two people claim the same field?**
A new boundary is measured against every registered field nearby. If it takes in more than 10% of another field (a GPS walk drifts by a few metres, so neighbours may touch), it is refused. If that field belongs to someone else, officers get an alert that another farmer claims the land, so it can be settled with the village head before either field is financed again.

## Where the money goes

**What stops the loan being spent on something else?**
There is no cash to spend. The loan is a voucher for named inputs, redeemed at a registered agro-dealer, and the bank pays the dealer for exactly what was handed over. The second tranche, the top-dressing fertiliser, stays on hold until the satellites see the crop come up on that field; if nothing comes up, it stays held and an agent visits.

## Who gets credit

**Does the score treat women and men differently?**
No. Gender and age are never inputs to the score or the offer (`packages/engine/src/score.ts`, `offer.ts`). The score reads the field's farming record, the land cover, the rainfall and the farmer's training, membership of a verified collective, BVN check and repayment history.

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
Not at once. A field with a loan that isn't closed, including one whose inputs haven't been collected yet, can't be financed again until that loan is repaid. A boundary that takes in more than 10% of a registered field is refused at mapping.

**What if the satellites miss a real crop?**
Then a person decides, not the score. Standing water on a floodplain or in a paddy can hide a crop's green-up from the satellites. When the land-cover map calls at least 80% of a field cropland but the season record can't confirm farming, an application the score would decline goes to a loan officer instead, and an agent checks the field. If the officer approves, the loan is sized like a band C loan. Ghost farms are still declined, because the maps don't call that land cropland (`packages/engine/src/score.ts`).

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
Agents register collectives, farmers and fields, and capture land evidence and consent. Officers verify collectives and land evidence, decide reviews, confirm consent forms, record repayments, settle payments, and manage dealers and the credit policy. Dealers redeem vouchers. Administrators manage staff accounts. Wherever one person records something and another checks it (a collective, land evidence, a consent form), the same person can't do both. Every action is in the audit trail.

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

The four cooperatives the pilot farmers named are carried over as collectives awaiting verification. Their registration details and the fields' land documents were never collected, and SkyScore doesn't invent them: the pilot's loans already running carry on, but none of their members' next loans can open until an officer has verified the collective and the land evidence.
