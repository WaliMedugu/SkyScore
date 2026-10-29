import type { CropDef, Policy } from "./policy.ts";
import type { CropKey, Offer, OfferItem, ScoreResult } from "./types.ts";
import { addDays, round } from "./util.ts";

export interface OfferInput {
  score: ScoreResult;
  areaHa: number;
  crop: CropKey;
  /** Legume sown between the main crop's rows; must be one of the crop's companions. */
  companion?: CropKey | null;
  seasonYear: number;
  /** 1-12; defaults to the crop's usual planting month. */
  plantingMonth?: number;
  priorOnTimeLoans: number;
  policy: Policy;
}

/** Farm-gate price of a crop in a month (1–12), naira per tonne. */
export function priceIn(def: CropDef, month: number): number {
  return Math.round(def.pricePerT * (def.priceIndex?.[month - 1] ?? 1));
}

/** Can `companion` be sown between the rows of `crop` under this policy? */
export const canIntercrop = (policy: Policy, crop: CropKey, companion: CropKey | null | undefined) =>
  !companion || (companion !== crop && (policy.crops[crop].companions ?? []).includes(companion));

interface PackageLine {
  key: string;
  name: string;
  unit: string;
  qtyPerHa: number;
  unitPrice: number;
  tranche: 1 | 2;
}

/**
 * The inputs for one hectare. With a companion crop, its seed is added at the companion share, and so is
 * any input the main crop's package doesn't already supply (a field is weeded and fertilised once).
 */
function packageFor(policy: Policy, crop: CropKey, companion: CropKey | null): PackageLine[] {
  const main = policy.crops[crop].items;
  if (!companion) return main;
  const share = policy.lending.intercrop.companionShare;
  const have = new Set(main.map((i) => i.key));
  const extra = policy.crops[companion].items
    .filter((i) => i.key === "seed" || !have.has(i.key))
    .map((i) => ({ ...i, key: `${companion}-${i.key}`, qtyPerHa: i.qtyPerHa * share }));
  return [...main, ...extra];
}

/** Size an input loan from the field, the crop package and the score band, within what the harvest can repay. */
export function buildOffer(inp: OfferInput): Offer {
  const { score, crop, policy } = inp;
  const companion = inp.companion && canIntercrop(policy, crop, inp.companion) ? inp.companion : null;
  const def = policy.crops[crop];
  const L = policy.lending;
  const plantMonth = inp.plantingMonth ?? def.plantMonth;
  const plantingDate = `${inp.seasonYear}-${String(plantMonth).padStart(2, "0")}-15`;
  const greenupCheckFrom = addDays(plantingDate, policy.monitor.greenupFromWeek * 7);
  const greenupCheckBy = addDays(plantingDate, policy.monitor.greenupByWeek * 7);
  const dueDate = addDays(plantingDate, def.maturityDays + 30 + L.graceDays);
  const cap = L.caps[Math.min(inp.priorOnTimeLoans, L.caps.length - 1)];

  // The harvest: the main crop (a little less when it shares the field) plus the companion's.
  const comp = companion ? policy.crops[companion] : null;
  const mainYieldT = def.yieldT * inp.areaHa * (comp ? L.intercrop.mainYieldFactor : 1);
  const compYieldT = comp ? comp.yieldT * inp.areaHa * L.intercrop.companionShare : 0;
  const revenueIn = (month: number) => Math.round(mainYieldT * priceIn(def, month) + (comp ? compYieldT * priceIn(comp, month) : 0));
  // Farmers sell within a month of harvest to repay before the due date.
  const saleMonth = Number(addDays(plantingDate, def.maturityDays + 30).slice(5, 7));
  const expectedRevenue = revenueIn(saleMonth);
  let bestMonth = saleMonth;
  for (let m = 1; m <= 12; m++) if (revenueIn(m) > revenueIn(bestMonth)) bestMonth = m;

  const fees = 1 + L.interestFlat + L.insurancePremium;
  const affordable = Math.floor((L.maxRepaymentShare * expectedRevenue) / fees);

  const base: Offer = {
    eligible: false,
    reason: "",
    crop,
    companion,
    areaHa: round(inp.areaHa, 2),
    financedHa: 0,
    multiplier: 0,
    cap,
    affordable,
    capApplied: false,
    capReason: null,
    items: [],
    tranche1: 0,
    tranche2: 0,
    principal: 0,
    interest: 0,
    insurance: 0,
    totalRepayable: 0,
    plantingDate,
    greenupCheckFrom,
    greenupCheckBy,
    dueDate,
    expectedYieldT: round(mainYieldT + compYieldT, 2),
    saleMonth,
    expectedRevenue,
    bestMonth,
    bestRevenue: revenueIn(bestMonth),
    repaymentToRevenue: 0,
  };

  if (score.ghost) return { ...base, reason: "No farming history detected on this land." };
  if (score.decision === "DECLINE") return { ...base, reason: `Score ${score.score} (band ${score.band}) is below the lending threshold.` };

  const limit = Math.min(cap, affordable);
  const limitReason = affordable < cap ? "affordability" : "ladder";
  // A field below band C reaches review only through the cropland gate; an officer who approves it lends as for band C.
  const multiplier = L.multipliers[score.band as "A" | "B" | "C"] ?? (score.decision === "REVIEW" ? L.multipliers.C : 0);
  const lines = packageFor(policy, crop, companion);
  const perHa = lines.reduce((a, i) => a + i.qtyPerHa * i.unitPrice, 0);
  let financedHa = inp.areaHa * multiplier;
  let capApplied = false;
  if (financedHa * perHa > limit) {
    financedHa = limit / perHa;
    capApplied = true;
  }

  // Whole bags/units only; round down any item that would push the loan over the limit.
  const items: OfferItem[] = lines.map((i) => {
    const qty = Math.max(1, Math.round(i.qtyPerHa * financedHa));
    return { key: i.key, name: i.name, unit: i.unit, qty, unitPrice: i.unitPrice, amount: qty * i.unitPrice, tranche: i.tranche };
  });
  let principal = items.reduce((a, i) => a + i.amount, 0);
  for (let guard = 0; principal > limit && guard < 200; guard++) {
    const biggest = [...items].filter((i) => i.qty > 1).sort((a, b) => b.unitPrice - a.unitPrice)[0];
    if (!biggest) break;
    biggest.qty -= 1;
    biggest.amount = biggest.qty * biggest.unitPrice;
    principal = items.reduce((a, i) => a + i.amount, 0);
    capApplied = true;
  }
  // Even one unit of each input costs more than this field's harvest can repay.
  if (principal > limit)
    return {
      ...base,
      reason:
        limitReason === "affordability"
          ? "The expected harvest at harvest-time prices is too small to repay even the smallest input package."
          : "The smallest input package is above this farmer's current limit.",
    };

  const tranche1 = items.filter((i) => i.tranche === 1).reduce((a, i) => a + i.amount, 0);
  const tranche2 = principal - tranche1;
  const interest = Math.round(principal * L.interestFlat);
  const insurance = Math.round(principal * L.insurancePremium);
  const totalRepayable = principal + interest + insurance;

  return {
    ...base,
    eligible: true,
    reason: score.decision === "REVIEW" ? "Eligible for a smaller loan after officer review." : "Eligible.",
    financedHa: round(financedHa, 2),
    multiplier,
    capApplied,
    capReason: capApplied ? limitReason : null,
    items,
    tranche1,
    tranche2,
    principal,
    interest,
    insurance,
    totalRepayable,
    repaymentToRevenue: expectedRevenue ? round(totalRepayable / expectedRevenue, 3) : 0,
  };
}
