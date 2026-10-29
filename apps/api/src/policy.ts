import { DEFAULT_POLICY, mergePolicy, type Policy } from "@skyscore/engine";
import { getSetting, logEvent, now, run, saveSetting, tx } from "./db.ts";
import { ApiError } from "./util.ts";

let cached: Policy = DEFAULT_POLICY;
let loadedAt = 0;

/** The live credit policy (kept in memory; `refreshPolicy` reloads it from the database). */
export const getPolicy = (): Policy => cached;

/** Reload the saved policy at most once a minute, so every instance picks up an officer's change. */
export async function refreshPolicy(force = false): Promise<Policy> {
  if (!force && Date.now() - loadedAt < 60_000) return cached;
  cached = mergePolicy(DEFAULT_POLICY, (await getSetting<Partial<Policy>>("policy")) ?? {});
  loadedAt = Date.now();
  return cached;
}

/** Sanity rules a saved policy must keep, so a typo can't break scoring or lending. */
export function validatePolicy(p: Policy): string[] {
  const problems: string[] = [];
  const walk = (v: unknown, path: string) => {
    if (typeof v === "number" && !Number.isFinite(v)) problems.push(`${path} must be a number.`);
    else if (v && typeof v === "object") for (const [k, x] of Object.entries(v)) walk(x, path ? `${path}.${k}` : k);
  };
  walk(p, "");
  const w = p.score.weights;
  const sum = Object.values(w).reduce((a, b) => a + b, 0);
  if (Object.values(w).some((x) => typeof x !== "number" || x < 0)) problems.push("Score weights can't be negative.");
  if (Math.round(sum) !== 100) problems.push(`Score weights must add up to 100 (now ${sum}).`);
  const b = p.score.bands;
  if (!(b.A <= 100 && b.A > b.B && b.B > b.C && b.C > b.D && b.D > 0)) problems.push("Bands must step down: 100 ≥ A > B > C > D > 0.");
  for (const [band, m] of Object.entries(p.lending.multipliers)) if (!(m > 0 && m <= 1.5)) problems.push(`Band ${band} multiplier must be between 0 and 1.5.`);
  const caps = p.lending.caps;
  if (!Array.isArray(caps) || !caps.length || caps.some((c, i) => !(c > 0) || (i > 0 && c < caps[i - 1]))) problems.push("Loan caps must be positive and rise with each repaid loan.");
  if (!(p.lending.interestFlat >= 0 && p.lending.interestFlat <= 0.5)) problems.push("Flat interest must be between 0 and 50%.");
  if (!(p.lending.insurancePremium >= 0 && p.lending.insurancePremium <= 0.2)) problems.push("Insurance premium must be between 0 and 20%.");
  if (!(p.lending.voucherValidityDays >= 1 && p.lending.voucherValidityDays <= 365)) problems.push("Voucher validity must be 1–365 days.");
  if (!(p.lending.graceDays >= 0 && p.lending.graceDays <= 120)) problems.push("Grace period must be 0–120 days.");
  if (!(p.score.ghost.cap >= 0 && p.score.ghost.cap < b.D)) problems.push("The ghost-farm score cap must sit below band D.");
  if (!(p.score.landGate.minCropShare >= 0 && p.score.landGate.minCropShare <= 1)) problems.push("Land-cover gate must be a share between 0 and 1.");
  if (!(p.score.croplandGate.minCropShare > p.score.ghost.maxCropShare && p.score.croplandGate.minCropShare <= 1)) problems.push("Cropland gate must be a share above the ghost-farm cropland share, and at most 100%.");
  if (!(p.score.historyGate.minCultivated >= 0 && p.score.historyGate.minShare >= 0 && p.score.historyGate.minShare <= 1)) problems.push("History gate needs a season count ≥ 0 and a share between 0 and 1.");
  if (!(p.monitor.greenupFromWeek < p.monitor.greenupByWeek)) problems.push("The green-up check must open before it closes.");
  if (!(p.lending.maxRepaymentShare >= 0.05 && p.lending.maxRepaymentShare <= 1)) problems.push("Repayment may take between 5% and 100% of the harvest's value.");
  const col = p.lending.collective;
  if (!(col && Number.isInteger(col.minMembers) && col.minMembers >= 2 && col.minMembers <= 500)) problems.push("A collective's minimum membership must be a whole number from 2 to 500.");
  if (!(col && col.maxExposure >= Math.max(...p.lending.caps))) problems.push("A collective's limit must at least cover one member's largest loan.");
  if (!(p.lending.maxFieldOverlap >= 0 && p.lending.maxFieldOverlap <= 0.5)) problems.push("The allowed overlap between fields must be between 0% and 50%.");
  const ic = p.lending.intercrop;
  if (!(ic && ic.companionShare > 0 && ic.companionShare <= 1 && ic.mainYieldFactor > 0 && ic.mainYieldFactor <= 1)) problems.push("Intercropping shares must be above 0 and at most 1.");
  for (const c of Object.values(p.crops)) {
    if (!(c.maturityDays >= 60 && c.maturityDays <= 200)) problems.push(`${c.label}: maturity must be 60–200 days.`);
    if (!(c.plantMonth >= 1 && c.plantMonth <= 12)) problems.push(`${c.label}: planting month must be 1–12.`);
    if (!(c.peakNdvi > 0.3 && c.peakNdvi < 0.95)) problems.push(`${c.label}: peak NDVI must be between 0.3 and 0.95.`);
    if (!(c.yieldT > 0 && c.yieldT <= 20)) problems.push(`${c.label}: yield must be above 0 and at most 20 t/ha.`);
    if (!(c.pricePerT > 0)) problems.push(`${c.label}: the crop price must be above 0.`);
    if (!Array.isArray(c.priceIndex) || c.priceIndex.length !== 12 || c.priceIndex.some((v) => !(v >= 0.3 && v <= 3)))
      problems.push(`${c.label}: the monthly price index needs 12 values between 30% and 300% of the average.`);
    for (const k of c.companions ?? []) if (!p.crops[k] || k === c.key) problems.push(`${c.label}: companion "${k}" isn't another financed crop.`);
    for (const i of c.items) if (!(i.qtyPerHa >= 0 && i.unitPrice > 0)) problems.push(`${c.label}: ${i.name} needs a quantity ≥ 0 and a price above 0.`);
  }
  return problems;
}

async function store(policy: Policy, actorId: string, note: string) {
  await tx(async () => {
    await saveSetting("policy", policy, actorId);
    await run("INSERT INTO policy_versions(version, policy, note, changed_by, created_at) VALUES(?,?,?,?,?)", policy.version, JSON.stringify(policy), note, actorId, now());
    await logEvent("system", "policy", note === "reset" ? "POLICY_RESET" : "POLICY_CHANGED", `Credit policy v${policy.version} saved (${note}).`, actorId);
  });
  cached = policy;
  loadedAt = Date.now();
  return policy;
}

export async function savePolicyPatch(patch: Record<string, unknown>, actorId: string): Promise<Policy> {
  const current = await refreshPolicy(true);
  const merged = mergePolicy(current, patch);
  let problems: string[];
  try {
    problems = validatePolicy(merged);
  } catch {
    problems = ["The policy no longer has the expected structure."];
  }
  if (problems.length) throw new ApiError(422, "The policy change was not saved.", problems.map((message) => ({ field: "policy", message })));
  merged.version = (current.version ?? 1) + 1;
  return store(merged, actorId, `${Object.keys(patch).join(", ")} changed`);
}

/** Back to the calibrated defaults, as a new version (history is kept). */
export async function resetPolicy(actorId: string): Promise<Policy> {
  const current = await refreshPolicy(true);
  return store({ ...structuredClone(DEFAULT_POLICY), version: (current.version ?? 1) + 1 }, actorId, "reset");
}
