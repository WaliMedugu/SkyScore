// Application → offer → consent → loan → vouchers → settlement → monitoring → repayment.
import { randomInt } from "node:crypto";
import {
  addDays,
  canIntercrop,
  dealerPaid,
  expectedNdvi,
  feesCharged,
  insuranceClaim,
  mainTrack,
  monitorField,
  nextState,
  seasonFrames,
  usableOptical,
  repayment as repaymentEntry,
  voucherCode,
  voucherRedeemed,
  type Assessment,
  type CropKey,
  type JournalEntry,
  type LoanState,
  type MonitorResult,
  type Offer,
  type SatelliteBundle,
} from "@skyscore/engine";
import { NO_FARMER, analysisDto, bundleOf, fetchBundle, nextSeasonYear, startAnalysis } from "./analysis.ts";
import { checkPin, hashPin } from "./auth.ts";
import { assertCanApply, assertReady, getCollective, warnCollective } from "./collectives.ts";
import { config } from "./config.ts";
import { all, businessDate, json, lagosDate, logEvent, now, one, run, tx } from "./db.ts";
import { getPolicy } from "./policy.ts";
import { sendSms, sendSmsNow } from "./providers/sms.ts";
import { ApiError, conflict, id, naira, notFound } from "./util.ts";
import { farmerProfile, maskPhone, moneyOf, type ApplicationRow, type DealerRow, type FarmRow, type FarmerRow, type LoanRow, type VoucherItem, type VoucherRow } from "./views.ts";

const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const OPEN_STATES = "('ACTIVE','T2_RELEASED','T2_HELD','RESTRUCTURED','DEFAULTED')";

export async function postJournal(loanId: string | null, e: JournalEntry, at = now()) {
  await run("INSERT INTO journal(loan_id, kind, memo, postings, created_at) VALUES(?,?,?,?,?)", loanId, e.kind, e.memo, JSON.stringify(e.postings), at);
}

export async function getFarm(farmId: string) {
  const f = await one<FarmRow>("SELECT * FROM farms WHERE id = ?", farmId);
  if (!f) throw notFound("Farm");
  return f;
}
export async function getFarmer(farmerId: string) {
  const f = await one<FarmerRow>("SELECT * FROM farmers WHERE id = ?", farmerId);
  if (!f) throw notFound("Farmer");
  return f;
}
export async function getApplication(appId: string) {
  const a = await one<ApplicationRow>("SELECT * FROM applications WHERE id = ?", appId);
  if (!a) throw notFound("Application");
  return a;
}
export async function getLoan(loanId: string) {
  const l = await one<LoanRow>("SELECT * FROM loans WHERE id = ?", loanId);
  if (!l) throw notFound("Loan");
  return l;
}
export async function getVoucher(code: string) {
  const v = await one<VoucherRow>("SELECT * FROM vouchers WHERE code = ?", code.trim().toUpperCase());
  if (!v) throw notFound("Voucher");
  return v;
}

/**
 * Applications are judged on the history up to the start of the loan season, or up to today if the
 * season hasn't started: seasons still in progress never count.
 */
export const decisionDate = (seasonYear: number) => {
  const start = `${seasonYear}-03-01`;
  const today = businessDate();
  return start < today ? start : today;
};

/** The season a new application lends in: the next planting of the crop chosen for it. */
export const seasonYearFor = (crop: CropKey, plantingMonth?: number | null) => nextSeasonYear(businessDate(), plantingMonth ?? getPolicy().crops[crop].plantMonth);

/** "maize", or "maize with cowpea" when a legume shares the field. */
export function cropWords(crop: CropKey, companion?: CropKey | null) {
  const label = (k: CropKey) => (getPolicy().crops[k]?.label ?? k).toLowerCase();
  return companion ? `${label(crop)} with ${label(companion)}` : label(crop);
}

/** A short reference farmers quote when they pay, e.g. SKR-7K3Q-9XPA. */
const paymentRef = () => voucherCode().replace(/^SKY/, "SKR");

/* ── Applications ──────────────────────────────────────────────────────── */

export interface ApplicationChoice {
  seasonYear?: number;
  /** This season's crop; a field can be rotated from one season to the next. Defaults to the field's last crop. */
  crop?: CropKey;
  plantingMonth?: number;
  /** A legume sown between the main crop's rows. */
  companionCrop?: CropKey | null;
}

export async function createApplication(farmId: string, actorId: string, choice: ApplicationChoice = {}) {
  const farm = await getFarm(farmId);
  // The farmer's collective applies for them and is the borrower of record.
  const collective = await assertCanApply(await getFarmer(farm.farmer_id));
  const crops = getPolicy().crops;
  const crop = choice.crop ?? farm.crop;
  if (!crops[crop]) throw new ApiError(422, "Choose one of the crops SkyScore finances.");
  const companion = choice.companionCrop ?? null;
  if (companion && !canIntercrop(getPolicy(), crop, companion)) {
    const allowed = (crops[crop].companions ?? []).map((k) => crops[k]?.label.toLowerCase() ?? k);
    throw new ApiError(422, allowed.length ? `${crops[crop].label} can be intercropped with ${allowed.join(", ")} only.` : `${crops[crop].label} isn't financed with a companion crop.`);
  }
  const plantingMonth = choice.plantingMonth ?? (choice.crop && choice.crop !== farm.crop ? null : farm.planting_month);
  // The evidence model is calibrated on rain-fed crops; irrigated dry-season plots would need their own.
  if (plantingMonth && (plantingMonth < 4 || plantingMonth > 8)) throw new ApiError(422, "SkyScore finances rain-fed crops planted between April and August.");
  const seasonYear = choice.seasonYear ?? seasonYearFor(crop, plantingMonth);
  const year = Number(businessDate().slice(0, 4));
  if (seasonYear < year || seasonYear > year + 2) throw new ApiError(422, `Choose a season from ${year} to ${year + 2}.`);
  // Any loan not yet closed holds the field, including one whose inputs haven't been collected yet.
  const active = await one<{ id: string; state: string }>("SELECT id, state FROM loans WHERE farm_id = ? AND state NOT IN ('REPAID','DECLINED','EXPIRED') LIMIT 1", farmId);
  if (active) throw conflict(`This field still has an open loan (${active.state.replace(/_/g, " ").toLowerCase()}). It can be financed again once that loan is repaid.`);
  const open = await one<ApplicationRow>(
    "SELECT * FROM applications WHERE farm_id = ? AND season_year = ? AND status NOT IN ('DECLINED','ERROR') LIMIT 1",
    farmId,
    seasonYear,
  );
  if (open) throw conflict(`This field already has a ${seasonYear} application (${open.status.toLowerCase()}).`);

  const appId = id("app");
  await tx(async () => {
    await run(
      "INSERT INTO applications(id, farm_id, farmer_id, collective_id, status, season_year, crop, planting_month, companion_crop, created_by, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)",
      appId,
      farmId,
      farm.farmer_id,
      collective.id,
      "ANALYZING",
      seasonYear,
      crop,
      plantingMonth,
      companion,
      actorId,
      now(),
    );
    // The field's current use, shown on the map; earlier seasons keep their own crop on their application.
    if (crop !== farm.crop || (plantingMonth ?? null) !== (farm.planting_month ?? null))
      await run("UPDATE farms SET crop = ?, planting_month = ? WHERE id = ?", crop, plantingMonth, farmId);
    await logEvent(
      "application",
      appId,
      "CREATED",
      `${collective.name} applied for ${cropWords(crop, companion)} in the ${seasonYear} season on ${farm.name}; reading the satellite history.`,
      actorId,
    );
  });
  const job = await startAnalysis({
    polygon: json(farm.polygon)!,
    farmId,
    // Requests that wait for the score have no audience for a paced replay.
    paced: false,
    onDone: async (analysisId) => {
      try {
        await scoreApplication(appId, analysisId);
      } catch (e) {
        await run("UPDATE applications SET status = 'ERROR' WHERE id = ?", appId);
        await logEvent("application", appId, "ERROR", `Scoring failed: ${e instanceof Error ? e.message : e}`);
      }
    },
  });
  await run("UPDATE applications SET analysis_id = ? WHERE id = ?", job.analysisId, appId);
  await run("UPDATE farms SET analysis_id = ? WHERE id = ?", job.analysisId, farmId);
  job.listeners.add((e) => {
    if (e.type !== "error") return;
    void run("UPDATE applications SET status = 'ERROR' WHERE id = ?", appId);
    void logEvent("application", appId, "ERROR", "Satellite analysis failed; retry from the console.");
  });
  return { applicationId: appId, job, analysisId: job.analysisId, finished: job.finished };
}

/** Score an application from its finished analysis and set its status. */
export async function scoreApplication(appId: string, analysisId: string) {
  const app = await getApplication(appId);
  const farmer = await getFarmer(app.farmer_id);
  const collective = app.collective_id ? await getCollective(app.collective_id) : null;
  const dto = await analysisDto(analysisId, {
    farmer: farmerProfile(farmer, collective),
    asOf: decisionDate(app.season_year),
    crop: app.crop,
    companion: app.companion_crop,
    plantingMonth: app.planting_month ?? undefined,
    seasonYear: app.season_year,
  });
  if (!dto || !dto.ready) throw new ApiError(503, "Analysis not ready.");
  const { score, offer } = dto;
  const status = score.ghost || score.decision === "DECLINE" ? "DECLINED" : score.decision === "REVIEW" ? "REVIEW" : "APPROVED";
  const assessment: Pick<Assessment, "seasons" | "score" | "offer" | "asOf" | "clearPhotos" | "photosFound"> = {
    asOf: dto.asOf,
    seasons: dto.seasons,
    score,
    offer,
    clearPhotos: dto.clearPhotos,
    photosFound: dto.photosFound,
  };
  const crop = cropWords(app.crop, app.companion_crop);
  await tx(async () => {
    await run(
      "UPDATE applications SET status = ?, analysis_id = ?, score = ?, band = ?, decision = ?, ghost = ?, offer = ?, assessment = ? WHERE id = ?",
      status,
      analysisId,
      score.score,
      score.band,
      score.decision,
      score.ghost,
      JSON.stringify(offer),
      JSON.stringify(assessment),
      appId,
    );
    await logEvent(
      "application",
      appId,
      status,
      score.ghost ? `Ghost farm: ${score.concerns[0]}` : `SkyScore ${score.score} (band ${score.band}) → ${status.toLowerCase()}.`,
      null,
      { score: score.score, band: score.band },
    );
    if (status === "APPROVED" && offer?.eligible) {
      await sendSms(farmer.phone, `Good news ${farmer.first_name}! Ecobank SkyScore has approved ${naira(offer.principal)} of inputs for your ${crop} farm. Your agent will confirm with you.`, "APPROVED");
    } else if (status === "DECLINED") {
      await sendSms(
        farmer.phone,
        score.ghost
          ? `Dear ${farmer.first_name}, we could not find farming activity on the land submitted for your SkyScore application. Please see your agent.`
          : `Dear ${farmer.first_name}, your SkyScore application can't be approved this season. Your agent can explain how to qualify next season.`,
        "DECLINED",
      );
    }
  });
}

export async function decideApplication(appId: string, action: "approve" | "decline", note: string, officerId: string | null) {
  const app = await getApplication(appId);
  if (!["REVIEW", "APPROVED", "DECLINED"].includes(app.status)) throw conflict(`An application that is ${app.status.toLowerCase()} can't be changed.`);
  const offer = json<Offer>(app.offer);
  if (action === "approve") {
    if (app.ghost) throw conflict("A ghost-farm application can't be approved. Ask the agent to re-map the real field.");
    if (!offer?.eligible) throw conflict("There is no eligible offer for this application.");
  }
  const status = action === "approve" ? "APPROVED" : "DECLINED";
  const farmer = await getFarmer(app.farmer_id);
  await tx(async () => {
    await run("UPDATE applications SET status = ?, officer_id = ?, officer_note = ?, decided_at = ? WHERE id = ?", status, officerId, note, now(), appId);
    await logEvent("application", appId, `OFFICER_${status}`, `Loan officer ${action}d: ${note || "no note"}`, officerId);
    if (status === "APPROVED") await sendSms(farmer.phone, `Good news ${farmer.first_name}! Your SkyScore input loan of ${naira(offer!.principal)} has been approved by Ecobank.`, "APPROVED");
  });
}

/** Send the farmer a one-time code to consent to the loan (they read it to the agent). */
export async function sendOtp(appId: string, actorId: string) {
  const app = await getApplication(appId);
  if (app.status !== "APPROVED") throw conflict("Only an approved application can be accepted.");
  // No code goes out for a loan that couldn't open.
  await assertReady(app);
  const farmer = await getFarmer(app.farmer_id);
  const offer = json<Offer>(app.offer)!;
  const otp = String(randomInt(100000, 1000000));
  await sendSmsNow(
    farmer.phone,
    `Your SkyScore code is ${otp}. Give it to your agent ONLY to accept ${naira(offer.principal)} of farm inputs. Ecobank will never ask for your PIN.`,
    "OTP",
  );
  await run("UPDATE applications SET otp_hash = ?, otp_expires = ? WHERE id = ?", hashPin(otp), new Date(Date.now() + 10 * 60_000).toISOString(), appId);
  await logEvent("application", appId, "OTP_SENT", `Consent code sent to ${maskPhone(farmer.phone)}.`, actorId);
  return { sent: true, to: maskPhone(farmer.phone) };
}

/** Farmer consented with the code from their SMS: create the loan, issue tranche 1, hold tranche 2. */
export async function acceptApplication(appId: string, otp: string, actorId: string) {
  const app = await getApplication(appId);
  if (app.status !== "APPROVED") throw conflict("Only an approved application can be accepted.");
  if (!app.otp_hash || !app.otp_expires || app.otp_expires < new Date().toISOString()) throw new ApiError(422, "The code has expired. Send a new one.");
  if (!checkPin(otp, app.otp_hash)) throw new ApiError(422, "That code is wrong. Check the SMS and try again.");
  return openLoan(app, actorId, "the one-time code from their SMS");
}

/** Consent signed on the paper loan form at the branch or hub (an officer records the form's reference). */
export async function acceptInPerson(appId: string, formRef: string, actorId: string) {
  const app = await getApplication(appId);
  if (app.status !== "APPROVED") throw conflict("Only an approved application can be accepted.");
  if (app.consent_form_by && app.consent_form_by === actorId) throw conflict("Someone else must confirm a consent form you captured.");
  return openLoan(app, actorId, `a signed consent form (${formRef.trim()})`);
}

/**
 * A field agent captured the farmer's signed paper consent form. A loan officer checks it and opens the
 * loan (maker–checker): whoever collects the consent can't also open the loan on it.
 */
export async function submitConsentForm(appId: string, formRef: string, actorId: string) {
  const app = await getApplication(appId);
  if (app.status !== "APPROVED") throw conflict("Only an approved offer can be accepted.");
  const ref = formRef.trim();
  const farmer = await getFarmer(app.farmer_id);
  await tx(async () => {
    await run("UPDATE applications SET consent_form_ref = ?, consent_form_by = ?, consent_form_at = ? WHERE id = ?", ref, actorId, now(), app.id);
    if (!(await one("SELECT 1 FROM alerts WHERE type = 'CONSENT' AND status = 'OPEN' AND farm_id = ?", app.farm_id)))
      await run(
        "INSERT INTO alerts(id, loan_id, farm_id, type, severity, title, detail, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        id("alr"),
        null,
        app.farm_id,
        "CONSENT",
        "INFO",
        "Consent form to confirm",
        `${farmer.first_name} ${farmer.last_name} signed consent form ${ref}. Check it and open the loan.`,
        "OPEN",
        now(),
      );
    await logEvent("application", app.id, "CONSENT_FORM_SUBMITTED", `Signed consent form ${ref} captured by the field agent; waiting for a loan officer to confirm it.`, actorId);
  });
  return { status: "WAITING_FOR_OFFICER" as const, formRef: ref };
}

/** An officer sends a consent form back (unsigned, unreadable, wrong person): the agent captures it again. */
export async function returnConsentForm(appId: string, note: string, actorId: string) {
  const app = await getApplication(appId);
  if (!app.consent_form_ref) throw conflict("There is no consent form waiting on this application.");
  await tx(async () => {
    await run("UPDATE applications SET consent_form_ref = NULL, consent_form_by = NULL, consent_form_at = NULL WHERE id = ?", app.id);
    await run("UPDATE alerts SET status = 'RESOLVED' WHERE type = 'CONSENT' AND status = 'OPEN' AND farm_id = ?", app.farm_id);
    await logEvent("application", app.id, "CONSENT_FORM_RETURNED", `Consent form ${app.consent_form_ref} returned to the field agent: ${note.trim()}`, actorId);
  });
}

async function openLoan(app: ApplicationRow, actorId: string, how: string) {
  // The collective is verified and in good standing, and the land evidence has been checked.
  await assertReady(app);
  const offer = json<Offer>(app.offer)!;
  const farmer = await getFarmer(app.farmer_id);
  const farm = await getFarm(app.farm_id);
  return tx(async () => {
    const loanId = await createLoan(app, offer, farmer, farm, actorId);
    await run("UPDATE applications SET status = 'ACCEPTED', otp_hash = NULL, otp_expires = NULL WHERE id = ?", app.id);
    await run("UPDATE alerts SET status = 'RESOLVED' WHERE type = 'CONSENT' AND status = 'OPEN' AND farm_id = ?", app.farm_id);
    await run("UPDATE farmers SET consent_at = COALESCE(consent_at, ?) WHERE id = ?", now(), farmer.id);
    await logEvent("application", app.id, "ACCEPTED", `${farmer.first_name} accepted the offer with ${how}.`, actorId);
    return loanId;
  });
}

export async function createLoan(app: ApplicationRow, offer: Offer, farmer: FarmerRow, farm: FarmRow, actorId: string | null, at = now()) {
  const loanId = id("loan");
  const state: LoanState = nextState("OFFERED", "ACCEPT");
  await run(
    `INSERT INTO loans(id, application_id, farmer_id, farm_id, collective_id, state, crop, companion_crop, principal, interest, insurance, total, tranche1, tranche2,
       season_year, planting_date, due_date, payment_ref, health, created_at, updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    loanId,
    app.id,
    farmer.id,
    farm.id,
    app.collective_id ?? null,
    state,
    // The crop of the approved offer, which can differ from the field's crop in another season.
    offer.crop ?? app.crop,
    offer.companion ?? app.companion_crop ?? null,
    offer.principal,
    offer.interest,
    offer.insurance,
    offer.totalRepayable,
    offer.tranche1,
    offer.tranche2,
    app.season_year,
    offer.plantingDate,
    offer.dueDate,
    paymentRef(),
    "NO_DATA",
    at,
    at,
  );
  const L = getPolicy().lending;
  const items = (t: 1 | 2): VoucherItem[] => offer.items.filter((i) => i.tranche === t).map((i) => ({ name: i.name, unit: i.unit, qty: i.qty, amount: i.amount }));
  const t1 = voucherCode();
  await run(
    "INSERT INTO vouchers(code, loan_id, tranche, amount, items, status, issued_at, expires_at) VALUES(?,?,?,?,?,?,?,?)",
    t1,
    loanId,
    1,
    offer.tranche1,
    JSON.stringify(items(1)),
    "ISSUED",
    at,
    addDays(at.slice(0, 10), L.voucherValidityDays),
  );
  if (offer.tranche2 > 0) {
    await run("INSERT INTO vouchers(code, loan_id, tranche, amount, items, status) VALUES(?,?,?,?,?,?)", voucherCode(), loanId, 2, offer.tranche2, JSON.stringify(items(2)), "HELD");
  }
  const list = items(1).map((i) => `${i.qty} x ${i.name}`).join(", ");
  await sendSms(farmer.phone, `Your Ecobank input voucher is ${t1}: ${list}. Show it at any SkyScore agro-dealer. Valid ${L.voucherValidityDays} days.`, "VOUCHER");
  await logEvent("loan", loanId, "CREATED", `Loan ${naira(offer.principal)} created; tranche 1 voucher ${t1} issued, tranche 2 held until the crop greens up.`, actorId);
  return loanId;
}

/* ── Vouchers and dealer settlement ────────────────────────────────────── */

/** A dealer hands over the inputs: the loan is drawn and the bank is instructed to pay the dealer. */
export async function redeemVoucher(code: string, dealerId: string, actorId: string | null, at = now()) {
  const v = await getVoucher(code);
  if (v.status === "HELD") throw conflict("This voucher is on hold: the satellite hasn't confirmed the crop yet.");
  if (v.status !== "ISSUED") throw conflict(`This voucher was already ${v.status.toLowerCase()}.`);
  if (v.expires_at && v.expires_at < businessDate()) throw conflict("This voucher has expired.");
  const dealer = await one<DealerRow>("SELECT * FROM dealers WHERE id = ?", dealerId);
  if (!dealer || !dealer.active) throw notFound("Agro-dealer");
  const loan = await getLoan(v.loan_id);
  const farmer = await getFarmer(loan.farmer_id);
  const payoutId = id("pay");
  await tx(async () => {
    // Only one redemption can win if two dealers scan the same code at once.
    const claimed = await run("UPDATE vouchers SET status = 'REDEEMED', dealer_id = ?, redeemed_at = ? WHERE code = ? AND status = 'ISSUED'", dealer.id, at, v.code);
    if (!claimed.changes) throw conflict("This voucher was just redeemed.");
    await postJournal(loan.id, voucherRedeemed(loan.id, dealer.id, v.amount, v.code), at);
    await run(
      `INSERT INTO payouts(id, kind, loan_id, dealer_id, voucher_code, amount, beneficiary_name, bank_name, account_no, status, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?)`,
      payoutId,
      "DEALER_PAYOUT",
      loan.id,
      dealer.id,
      v.code,
      v.amount,
      dealer.account_name ?? dealer.name,
      dealer.bank_name,
      dealer.account_no,
      "PENDING",
      at,
    );
    if (v.tranche === 1) {
      await postJournal(loan.id, feesCharged(loan.id, loan.interest, loan.insurance), at);
      await run("UPDATE loans SET state = ?, updated_at = ? WHERE id = ?", nextState(loan.state as LoanState, "REDEEM_T1"), at, loan.id);
    }
    await sendSms(farmer.phone, `${dealer.name} has given you your SkyScore inputs (voucher ${v.code}, ${naira(v.amount)}). Good farming!`, "REDEEMED");
    await logEvent("loan", loan.id, "VOUCHER_REDEEMED", `${dealer.name} redeemed tranche ${v.tranche} voucher ${v.code} (${naira(v.amount)}); payment instruction ${payoutId} sent to the bank.`, actorId);
  });
  return { code: v.code, amount: v.amount, dealer: dealer.name, payout: { id: payoutId, status: "PENDING" as const } };
}

export interface PayoutRow {
  id: string;
  kind: "DEALER_PAYOUT" | "INSURANCE_CLAIM";
  loan_id: string | null;
  dealer_id: string | null;
  voucher_code: string | null;
  amount: number;
  beneficiary_name: string | null;
  bank_name: string | null;
  account_no: string | null;
  status: "PENDING" | "SETTLED" | "FAILED";
  bank_reference: string | null;
  note: string | null;
  settled_by: string | null;
  settled_at: string | null;
  created_at: string;
}

export async function listPayouts(status?: string) {
  const where = status && /^[A-Z]+$/.test(status) ? "WHERE p.status = ?" : "";
  return all<PayoutRow & { dealer_name: string | null; settled_by_name: string | null }>(
    `SELECT p.*, d.name AS dealer_name, s.full_name AS settled_by_name FROM payouts p
     LEFT JOIN dealers d ON d.id = p.dealer_id LEFT JOIN profiles s ON s.id = p.settled_by
     ${where} ORDER BY p.created_at DESC LIMIT 500`,
    ...(where ? [status] : []),
  );
}

/** Bank staff confirm (or reject) a payment instruction with the bank's own reference. */
export async function settlePayout(payoutId: string, outcome: "SETTLED" | "FAILED", bankReference: string | undefined, note: string | undefined, actorId: string | null) {
  const p = await one<PayoutRow>("SELECT * FROM payouts WHERE id = ?", payoutId);
  if (!p) throw notFound("Payment instruction");
  if (p.status === "SETTLED") throw conflict("This payment is already settled.");
  if (outcome === "SETTLED" && !bankReference?.trim()) throw new ApiError(422, "Enter the bank's transaction reference.");
  const at = now();
  await tx(async () => {
    await run(
      "UPDATE payouts SET status = ?, bank_reference = ?, note = ?, settled_by = ?, settled_at = ? WHERE id = ?",
      outcome,
      bankReference?.trim() || null,
      note?.trim() || null,
      actorId,
      at,
      payoutId,
    );
    if (outcome === "SETTLED" && p.kind === "DEALER_PAYOUT" && p.dealer_id && p.voucher_code) {
      await postJournal(p.loan_id, dealerPaid(p.dealer_id, p.amount, p.voucher_code), at);
      await run("UPDATE vouchers SET settled_at = ? WHERE code = ?", at, p.voucher_code);
    }
    await logEvent(
      p.loan_id ? "loan" : "payout",
      p.loan_id ?? p.id,
      outcome === "SETTLED" ? "PAYOUT_SETTLED" : "PAYOUT_FAILED",
      `${p.kind === "DEALER_PAYOUT" ? "Dealer payment" : "Insurance claim"} ${p.id} of ${naira(p.amount)} ${outcome === "SETTLED" ? `settled (ref ${bankReference})` : `failed${note ? `: ${note}` : ""}`}.`,
      actorId,
    );
  });
  return one<PayoutRow>("SELECT * FROM payouts WHERE id = ?", payoutId);
}

const csvCell = (v: unknown) => {
  const s = v === null || v === undefined ? "" : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Pending payment instructions as CSV, for the bank's payment system. */
export async function payoutsCsv(status = "PENDING") {
  const rows = await listPayouts(status);
  const head = ["instruction_id", "kind", "beneficiary", "bank", "account_no", "amount_ngn", "voucher", "loan", "created_at"];
  const lines = rows.map((r) => [r.id, r.kind, r.beneficiary_name ?? r.dealer_name, r.bank_name, r.account_no, r.amount, r.voucher_code, r.loan_id, r.created_at].map(csvCell).join(","));
  return [head.join(","), ...lines].join("\n");
}

/* ── Monitoring ────────────────────────────────────────────────────────── */

/** The bundle that covers a loan's season: the field's latest analysis, topped up with photos newer than 3 days. */
async function seasonBundle(loan: LoanRow, asOf: string): Promise<SatelliteBundle> {
  const farm = await getFarm(loan.farm_id);
  let b = farm.analysis_id ? await bundleOf(farm.analysis_id) : null;
  if (!b) throw new ApiError(503, "This field has no satellite analysis yet.");
  const covered = b.fetchedAt.slice(0, 10);
  if (addDays(covered, 3) < asOf) {
    const fresh = await fetchBundle(json(farm.polygon)!, { asOf, fromYear: loan.season_year, denseFromYear: loan.season_year });
    const seen = new Set(b.optical.map((o) => o.sceneId));
    const seenRadar = new Set(b.radar.map((r) => r.sceneId));
    b = {
      ...b,
      optical: [...b.optical, ...fresh.optical.filter((o) => !seen.has(o.sceneId))],
      radar: [...b.radar, ...fresh.radar.filter((r) => !seenRadar.has(r.sceneId))],
      fetchedAt: fresh.fetchedAt,
    };
    await run("UPDATE analyses SET bundle = ? WHERE id = ?", JSON.stringify(b), farm.analysis_id);
  }
  return b;
}

/** NDVI of the bare field before this season's planting, from the application's season analysis. */
async function seasonPreMin(loan: LoanRow): Promise<number | null> {
  const app = await getApplication(loan.application_id);
  return json<{ seasons: { year: number; preMin: number | null }[] }>(app.assessment)?.seasons.find((s) => s.year === loan.season_year)?.preMin ?? null;
}

export async function monitorLoan(loanId: string, asOfIn?: string, actorId: string | null = null): Promise<MonitorResult> {
  const loan = await getLoan(loanId);
  const asOf = asOfIn ?? businessDate();
  const b = await seasonBundle(loan, asOf);
  const m = monitorField({ crop: loan.crop, plantingDate: loan.planting_date, asOf, optical: b.optical, radar: b.radar, preMin: await seasonPreMin(loan), policy: getPolicy() });
  await applyMonitor(loan, m, actorId);
  return m;
}

/** Act on a monitoring result: release or hold tranche 2, raise and clear alerts, file insurance claims, send reminders. */
export async function applyMonitor(loan: LoanRow, m: MonitorResult, actorId: string | null) {
  const farmer = await getFarmer(loan.farmer_id);
  const at = now();
  await tx(async () => {
    await run("UPDATE loans SET monitor = ?, health = ?, monitored_at = ?, updated_at = ? WHERE id = ?", JSON.stringify(m), m.health, at, at, loan.id);
    const t2 = await one<VoucherRow>("SELECT * FROM vouchers WHERE loan_id = ? AND tranche = 2", loan.id);
    const state = loan.state as LoanState;
    if (m.trancheAction === "RELEASE" && t2?.status === "HELD" && (state === "ACTIVE" || state === "T2_HELD")) {
      await run("UPDATE vouchers SET status = 'ISSUED', issued_at = ?, expires_at = ? WHERE code = ?", at, addDays(m.asOf, getPolicy().lending.voucherValidityDays), t2.code);
      await run("UPDATE loans SET state = ? WHERE id = ?", nextState(state, "RELEASE_T2"), loan.id);
      const list = (json<VoucherItem[]>(t2.items) ?? []).map((i) => `${i.qty} x ${i.name}`).join(", ");
      await sendSms(farmer.phone, `Satellites confirm your crop is up! Tranche 2 voucher ${t2.code} is ready: ${list}.`, "TRANCHE");
      await logEvent("loan", loan.id, "T2_RELEASED", `Green-up verified from space on ${m.latestDate ?? m.asOf}; tranche 2 voucher ${t2.code} released.`, actorId);
    }
    if (m.trancheAction === "HOLD" && state === "ACTIVE") {
      await run("UPDATE loans SET state = ? WHERE id = ?", nextState(state, "HOLD_T2"), loan.id);
      await logEvent("loan", loan.id, "T2_HELD", "No green-up detected; tranche 2 held and an agent visit requested.", actorId);
    }
    // Conditions that can clear themselves (the crop came up, or recovered) close their open alerts.
    for (const type of ["NO_GREENUP", "UNVERIFIED", "STRESS"]) {
      if (m.alerts.some((a) => a.type === type)) continue;
      const cleared = await run("UPDATE alerts SET status = 'RESOLVED', ack_at = ? WHERE loan_id = ? AND type = ? AND status = 'OPEN'", at, loan.id, type);
      if (cleared.changes) await logEvent("loan", loan.id, `CLEARED_${type}`, `Cleared from space on ${fmtDate(m.asOf)}: ${m.summary}`, actorId);
    }
    for (const a of m.alerts) {
      if (a.type === "NO_DATA") continue;
      if (await one("SELECT 1 FROM alerts WHERE loan_id = ? AND type = ? AND status = 'OPEN'", loan.id, a.type)) continue;
      await run(
        "INSERT INTO alerts(id, loan_id, farm_id, type, severity, title, detail, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        id("alr"),
        loan.id,
        loan.farm_id,
        a.type,
        a.severity,
        a.title,
        a.detail,
        "OPEN",
        at,
      );
      await logEvent("loan", loan.id, `ALERT_${a.type}`, `${a.title}: ${a.detail}`, actorId);
      if (a.type === "FLOOD") {
        const claimed = await one("SELECT 1 FROM journal WHERE loan_id = ? AND kind = 'INSURANCE_CLAIM'", loan.id);
        const { outstanding } = await moneyOf(loan.id);
        if (!claimed && outstanding > 0) {
          const amount = Math.min(outstanding, Math.round(loan.principal * 0.5));
          await postJournal(loan.id, insuranceClaim(loan.id, amount, "flood detected by satellite"), at);
          await run(
            "INSERT INTO payouts(id, kind, loan_id, amount, beneficiary_name, status, note, created_at) VALUES(?,?,?,?,?,?,?,?)",
            id("pay"),
            "INSURANCE_CLAIM",
            loan.id,
            amount,
            "Crop insurance partner",
            "PENDING",
            `Parametric flood claim: ${a.detail}`.slice(0, 300),
            at,
          );
          await sendSms(farmer.phone, `Satellites detected flooding on your farm. Your SkyScore insurance has paid ${naira(amount)} towards your loan.`, "ALERT");
        }
      } else if (a.type === "STRESS") {
        await sendSms(farmer.phone, `Your ${loan.crop} looks stressed from space. Check for pests, weeds or water-logging; your agent will call you.`, "ALERT");
      } else if (a.type === "HARVEST") {
        const { outstanding } = await moneyOf(loan.id);
        if (outstanding > 0) await sendSms(farmer.phone, `Harvest time! Your SkyScore loan balance is ${naira(outstanding)}, due ${fmtDate(loan.due_date)}. ${payHow(loan)}`, "REMINDER");
      } else if (a.type === "NO_GREENUP") {
        await sendSms(farmer.phone, "We can't see a crop on your farm yet, so tranche 2 is on hold. Your agent will visit.", "ALERT");
      }
    }
  });
}

/** How a farmer pays: the collection account and the loan's reference. */
export function payHow(loan: Pick<LoanRow, "payment_ref">) {
  const c = config.collection;
  return c.accountNo
    ? `Pay to ${c.bank} ${c.accountNo} (${c.accountName}), reference ${loan.payment_ref}.`
    : `Pay at any Ecobank branch quoting reference ${loan.payment_ref}.`;
}

/** Loans still owing after their due date (which already includes the grace period) move to DEFAULTED. */
export async function sweepOverdue(date: string, actorId: string | null) {
  const late = await all<LoanRow>("SELECT * FROM loans WHERE state IN ('ACTIVE','T2_RELEASED','T2_HELD','RESTRUCTURED') AND due_date < ?", date);
  let n = 0;
  for (const l of late) {
    const { outstanding } = await moneyOf(l.id);
    if (outstanding <= 0) continue;
    const farmer = await getFarmer(l.farmer_id);
    await tx(async () => {
      await run("UPDATE loans SET state = ?, updated_at = ? WHERE id = ?", nextState(l.state as LoanState, "DEFAULT"), now(), l.id);
      await run(
        "INSERT INTO alerts(id, loan_id, farm_id, type, severity, title, detail, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        id("alr"),
        l.id,
        l.farm_id,
        "OVERDUE",
        "CRITICAL",
        "Repayment overdue",
        `${naira(outstanding)} still owed after the ${fmtDate(l.due_date)} due date.`,
        "OPEN",
        now(),
      );
      await sendSms(farmer.phone, `Your SkyScore loan of ${naira(outstanding)} is overdue. ${payHow(l)} Or talk to your agent about a plan.`, "REMINDER");
      await warnCollective(l.collective_id, `${farmer.first_name} ${farmer.last_name}`, outstanding);
      await logEvent("loan", l.id, "DEFAULTED", `Overdue: ${naira(outstanding)} owed after ${fmtDate(l.due_date)}.`, actorId);
    });
    n++;
  }
  return n;
}

/** Vouchers nobody collected before their expiry date. Nothing was disbursed for them, so the ledger is unchanged. */
export async function expireVouchers(date: string) {
  const stale = await all<{ code: string; loan_id: string; tranche: number; expires_at: string }>(
    "SELECT code, loan_id, tranche, expires_at FROM vouchers WHERE status = 'ISSUED' AND expires_at < ?",
    date,
  );
  for (const v of stale) {
    await tx(async () => {
      await run("UPDATE vouchers SET status = 'EXPIRED' WHERE code = ? AND status = 'ISSUED'", v.code);
      await logEvent("loan", v.loan_id, "VOUCHER_EXPIRED", `Tranche ${v.tranche} voucher ${v.code} expired uncollected on ${fmtDate(v.expires_at)}.`, null);
    });
  }
  return stale.length;
}

/** The daily run: check open loans from space (stalest first, within a time budget), then sweep overdue loans. */
export async function runDailyChecks(budgetMs = 240_000) {
  const started = Date.now();
  const today = businessDate();
  const loans = await all<LoanRow>(
    `SELECT * FROM loans WHERE state IN ${OPEN_STATES} AND (monitored_at IS NULL OR monitored_at < now() - interval '20 hours') ORDER BY monitored_at NULLS FIRST LIMIT 500`,
  );
  const results: { loanId: string; health?: string; error?: string }[] = [];
  for (const l of loans) {
    if (Date.now() - started > budgetMs) break;
    try {
      const m = await monitorLoan(l.id, today, null);
      results.push({ loanId: l.id, health: m.health });
    } catch (e) {
      results.push({ loanId: l.id, error: e instanceof Error ? e.message : String(e) });
    }
  }
  const defaulted = await sweepOverdue(today, null);
  const expired = await expireVouchers(today);
  await logEvent(
    "system",
    "cron",
    "DAILY_CHECKS",
    `${results.filter((r) => !r.error).length} of ${loans.length} loans checked from space; ${defaulted} moved to overdue; ${expired} vouchers expired.`,
    null,
  );
  return { date: today, due: loans.length, checked: results.filter((r) => !r.error).length, failed: results.filter((r) => r.error).length, defaulted, expired, results };
}

/** The season so far for one loan: observed greenness, the healthy-crop curve and photos, up to today. */
export async function seasonChart(loan: LoanRow) {
  const farm = await getFarm(loan.farm_id);
  const b = farm.analysis_id ? await bundleOf(farm.analysis_id) : null;
  if (!b) return null;
  const policy = getPolicy();
  const upTo = businessDate();
  const from = addDays(loan.planting_date, -60);
  const to = loan.due_date;
  const clear = new Set(usableOptical(b.optical, policy).map((o) => o.sceneId));
  const inWindow = (d: string) => d >= from && d <= to && d <= upTo;
  const pre = (await seasonPreMin(loan)) ?? 0.2;
  const weeks = Math.ceil((policy.crops[loan.crop].maturityDays + 30) / 7);
  // The healthy-crop curve starts when the photos say the crop went in (or the agreed date).
  const planted = json<MonitorResult>(loan.monitor)?.plantedAround ?? loan.planting_date;
  const observed = b.optical.filter((o) => inWindow(o.date)).map((o) => ({ date: o.date, ndvi: o.ndvi, clear: clear.has(o.sceneId), sceneId: o.sceneId }));
  return {
    plantingDate: loan.planting_date,
    plantedAround: planted === loan.planting_date ? null : planted,
    from,
    to,
    upTo,
    greenupWindow: [addDays(loan.planting_date, policy.monitor.greenupFromWeek * 7), addDays(loan.planting_date, policy.monitor.greenupByWeek * 7)],
    observed,
    radar: mainTrack(b.radar)
      .filter((r) => inWindow(r.date))
      .map((r) => ({ date: r.date, rvi: r.rvi, vhDb: r.vhDb, vvDb: r.vvDb })),
    expected: Array.from({ length: weeks + 1 }, (_, w) => ({ date: addDays(planted, w * 7), ndvi: Math.round(expectedNdvi(loan.crop, w, pre, policy) * 1000) / 1000 })),
    frames: seasonFrames(b, policy, loan.season_year).filter((f) => f.date <= upTo),
  };
}

/** Re-score an application (after a policy change), or restart its satellite analysis if that failed. */
export async function rescoreApplication(appId: string, actorId: string) {
  const app = await getApplication(appId);
  if (app.status === "ACCEPTED") throw conflict("This application has already become a loan.");
  if (app.status === "ANALYZING") throw conflict("Still reading the satellite history for this field.");
  const done = app.analysis_id ? (await one<{ status: string }>("SELECT status FROM analyses WHERE id = ?", app.analysis_id))?.status === "done" : false;
  if (done) {
    await scoreApplication(app.id, app.analysis_id!);
    await logEvent("application", app.id, "RESCORED", "Re-scored with the current credit policy.", actorId);
    return { jobId: null, finished: Promise.resolve() };
  }
  const farm = await getFarm(app.farm_id);
  await run("UPDATE applications SET status = 'ANALYZING' WHERE id = ?", app.id);
  const job = await startAnalysis({ polygon: json(farm.polygon)!, farmId: farm.id, fresh: true, paced: false, onDone: (aid) => scoreApplication(app.id, aid) });
  await run("UPDATE applications SET analysis_id = ? WHERE id = ?", job.analysisId, app.id);
  await run("UPDATE farms SET analysis_id = ? WHERE id = ?", job.analysisId, farm.id);
  job.listeners.add((e) => {
    if (e.type === "error") void run("UPDATE applications SET status = 'ERROR' WHERE id = ?", app.id);
  });
  await logEvent("application", app.id, "RETRY", "Satellite analysis restarted.", actorId);
  return { jobId: job.id, finished: job.finished };
}

/* ── Repayment ─────────────────────────────────────────────────────────── */

export type RepaymentChannel = "BRANCH" | "TRANSFER" | "AGENT" | "USSD" | "APP" | "COLLECTIVE";

/**
 * Record money the bank has received for a loan, with the bank's reference. `COLLECTIVE` is the member's
 * collective paying on their behalf, as it does when a member falls behind.
 */
export async function recordRepayment(loanId: string, amount: number, channel: RepaymentChannel, bankReference: string, actorId: string | null, at = now()) {
  const loan = await getLoan(loanId);
  const payer = channel === "COLLECTIVE" ? (loan.collective_id ? await getCollective(loan.collective_id) : null) : null;
  if (channel === "COLLECTIVE" && !payer) throw new ApiError(422, "This loan wasn't made through a collective, so a collective can't pay it.");
  if (!["ACTIVE", "T2_RELEASED", "T2_HELD", "RESTRUCTURED", "DEFAULTED"].includes(loan.state)) throw conflict(`A loan that is ${loan.state.toLowerCase()} can't take repayments.`);
  const { outstanding } = await moneyOf(loan.id);
  if (!(amount > 0)) throw new ApiError(422, "Enter an amount above zero.");
  if (amount > outstanding) throw new ApiError(422, `That's more than the ${naira(outstanding)} owed.`);
  const ref = bankReference.trim();
  if (!ref) throw new ApiError(422, "Enter the bank's transaction or receipt reference.");
  if (await one("SELECT 1 FROM repayments WHERE bank_reference = ?", ref)) throw conflict("A repayment with this bank reference is already recorded.");
  const farmer = await getFarmer(loan.farmer_id);
  const left = outstanding - amount;
  const via = payer ? `from ${payer.name} on ${farmer.first_name}'s behalf` : `via ${channel.toLowerCase()}`;
  await tx(async () => {
    await run(
      "INSERT INTO repayments(id, loan_id, amount, channel, bank_reference, collective_id, recorded_by, created_at) VALUES(?,?,?,?,?,?,?,?)",
      id("rep"),
      loan.id,
      amount,
      channel,
      ref,
      payer?.id ?? null,
      actorId,
      at,
    );
    await postJournal(loan.id, repaymentEntry(loan.id, farmer.id, amount, channel, payer ? `collective:${payer.id}` : undefined), at);
    if (left <= 0) {
      await run("UPDATE loans SET state = ?, updated_at = ? WHERE id = ?", nextState(loan.state as LoanState, "REPAY_FULL"), at, loan.id);
      // The farmer's limit rises only for a loan they cleared themselves by the due date, not one their collective covered.
      if (!payer && lagosDate(at) <= loan.due_date) await run("UPDATE farmers SET prior_on_time = prior_on_time + 1 WHERE id = ?", farmer.id);
      await run("UPDATE alerts SET status = 'RESOLVED' WHERE loan_id = ? AND status = 'OPEN'", loan.id);
      await sendSms(
        farmer.phone,
        payer ? `Your SkyScore loan has been cleared by ${payer.name}. Settle with your collective as agreed.` : `Loan fully repaid. Thank you ${farmer.first_name}! Your next SkyScore limit has gone up.`,
        "RECEIPT",
      );
      await logEvent("loan", loan.id, "REPAID", `Fully repaid: ${naira(amount)} ${via} (ref ${ref}).`, actorId);
    } else {
      await sendSms(farmer.phone, `Received ${naira(amount)} for your SkyScore loan${payer ? ` from ${payer.name}` : ""}. Balance ${naira(left)}.`, "RECEIPT");
      await logEvent("loan", loan.id, "REPAYMENT", `${naira(amount)} received ${via} (ref ${ref}); ${naira(left)} left.`, actorId);
    }
    if (payer) await logEvent("collective", payer.id, "PAID_FOR_MEMBER", `Paid ${naira(amount)} on ${farmer.first_name} ${farmer.last_name}'s loan (ref ${ref}).`, actorId);
  });
  return { paid: amount, outstanding: Math.max(0, left), state: left <= 0 ? "REPAID" : loan.state };
}

/* ── Farmers ───────────────────────────────────────────────────────────── */

export async function setUssdPin(farmerId: string, pin: string) {
  if (!/^\d{4}$/.test(pin)) throw new ApiError(422, "A USSD PIN has 4 digits.");
  await run("UPDATE farmers SET ussd_pin_hash = ? WHERE id = ?", hashPin(pin), farmerId);
}

/** A farmer asked to be called back (USSD): it becomes an open task for the field team. */
export async function requestCallback(farmer: FarmerRow, loanId: string | null) {
  const farm = await one<{ id: string }>("SELECT id FROM farms WHERE farmer_id = ? ORDER BY created_at DESC LIMIT 1", farmer.id);
  const open = await one("SELECT 1 FROM alerts WHERE type = 'CALLBACK' AND status = 'OPEN' AND (loan_id = ? OR farm_id = ?)", loanId, farm?.id ?? null);
  if (open) return;
  await run(
    "INSERT INTO alerts(id, loan_id, farm_id, type, severity, title, detail, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
    id("alr"),
    loanId,
    farm?.id ?? null,
    "CALLBACK",
    "INFO",
    "Farmer asked for a call",
    `${farmer.first_name} ${farmer.last_name} (${farmer.phone}) asked to be called back from USSD.`,
    "OPEN",
    now(),
  );
}

export { NO_FARMER };
