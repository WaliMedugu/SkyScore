// Row → JSON shapes shared by the web console and the field app. Lists load their related rows in a fixed
// number of queries (never one query per row), so pages stay fast however long the list is.
import { accounts, balanceOf, type CropKey, type JournalEntry, type MonitorResult, type Offer, type Polygon } from "@skyscore/engine";
import { collectiveRef, landDto, loanReadiness, type CollectiveRow, type LandRow } from "./collectives.ts";
import { all, json, one } from "./db.ts";
import { getPolicy } from "./policy.ts";

export interface FarmerRow {
  id: string;
  first_name: string;
  last_name: string;
  phone: string;
  gender: string | null;
  birth_year: number | null;
  bvn_hash: string | null;
  bvn_last4: string | null;
  bvn_verified: boolean;
  bvn_checked_at: string | null;
  bvn_provider: string | null;
  nin_last4: string | null;
  hub: string | null;
  trained: boolean;
  cooperative: string | null;
  language: string;
  account_no: string | null;
  consent_at: string | null;
  prior_on_time: number;
  ussd_pin_hash: string | null;
  sms_ok: boolean;
  collective_id: string | null;
  member_role: string;
  joined_at: string | null;
  created_by: string | null;
  created_at: string;
}
export interface FarmRow {
  id: string;
  farmer_id: string;
  name: string;
  polygon: Polygon;
  polygon_key: string;
  area_ha: number;
  lng: number;
  lat: number;
  crop: CropKey;
  planting_month: number | null;
  tenure: string | null;
  place: string | null;
  state: string | null;
  map_method: string | null;
  mapped_by: string | null;
  analysis_id: string | null;
  created_at: string;
}
export interface ApplicationRow {
  id: string;
  farm_id: string;
  farmer_id: string;
  analysis_id: string | null;
  status: string;
  season_year: number;
  crop: CropKey;
  planting_month: number | null;
  companion_crop: CropKey | null;
  score: number | null;
  band: string | null;
  decision: string | null;
  ghost: boolean | null;
  offer: Offer | null;
  assessment: Record<string, unknown> | null;
  officer_id: string | null;
  officer_note: string | null;
  decided_at: string | null;
  otp_hash: string | null;
  otp_expires: string | null;
  consent_form_ref: string | null;
  consent_form_by: string | null;
  consent_form_at: string | null;
  collective_id: string | null;
  created_by: string | null;
  created_at: string;
}
export interface LoanRow {
  id: string;
  application_id: string;
  farmer_id: string;
  farm_id: string;
  state: string;
  crop: CropKey;
  companion_crop: CropKey | null;
  principal: number;
  interest: number;
  insurance: number;
  total: number;
  tranche1: number;
  tranche2: number;
  season_year: number;
  planting_date: string;
  due_date: string;
  payment_ref: string;
  health: string;
  monitor: MonitorResult | null;
  monitored_at: string | null;
  collective_id: string | null;
  created_at: string;
  updated_at: string;
}
export interface VoucherItem {
  name: string;
  unit: string;
  qty: number;
  amount: number;
}
export interface VoucherRow {
  code: string;
  loan_id: string;
  tranche: number;
  amount: number;
  items: VoucherItem[];
  status: string;
  dealer_id: string | null;
  issued_at: string | null;
  expires_at: string | null;
  redeemed_at: string | null;
  settled_at: string | null;
}
export interface DealerRow {
  id: string;
  name: string;
  owner: string | null;
  phone: string | null;
  address: string | null;
  state: string | null;
  lng: number | null;
  lat: number | null;
  bank_name: string | null;
  account_no: string | null;
  account_name: string | null;
  active: boolean;
  created_at: string;
}

/** `WHERE col IN (…)` for a list of ids, passed as one JSON parameter. */
/** `col IN (…)` for a list passed as one JSON-array parameter. */
export const inList = (col: string) => `${col} IN (SELECT jsonb_array_elements_text(?::jsonb))`;
const uniq = (xs: (string | null | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))];
const byKey = <T, K extends keyof T>(rows: T[], key: K) => new Map(rows.map((r) => [r[key] as unknown as string, r]));
function groupBy<T, K extends keyof T>(rows: T[], key: K) {
  const m = new Map<string, T[]>();
  for (const r of rows) {
    const k = r[key] as unknown as string;
    m.set(k, [...(m.get(k) ?? []), r]);
  }
  return m;
}

async function fetchIn<T>(table: string, col: string, ids: string[], order = ""): Promise<T[]> {
  if (!ids.length) return [];
  return all<T>(`SELECT * FROM ${table} WHERE ${inList(col)} ${order}`, JSON.stringify(ids));
}

const age = (by: number | null) => (by ? new Date().getUTCFullYear() - by : null);
export const maskPhone = (p: string) => `${p.slice(0, 4)}•••${p.slice(-3)}`;

export function farmerDto(r: FarmerRow, collective?: CollectiveRow | null) {
  return {
    id: r.id,
    firstName: r.first_name,
    lastName: r.last_name,
    name: `${r.first_name} ${r.last_name}`,
    phone: r.phone,
    gender: r.gender,
    birthYear: r.birth_year,
    age: age(r.birth_year),
    bvnMasked: r.bvn_last4 ? `•••••••${r.bvn_last4}` : null,
    bvnVerified: !!r.bvn_verified,
    bvnCheckedAt: r.bvn_checked_at,
    hub: r.hub,
    trained: !!r.trained,
    collective: collectiveRef(collective),
    memberRole: r.member_role,
    joinedAt: r.joined_at,
    language: r.language,
    accountNo: r.account_no,
    priorOnTimeLoans: r.prior_on_time,
    consentAt: r.consent_at,
    ussdPinSet: !!r.ussd_pin_hash,
    smsOk: !!r.sms_ok,
    createdAt: r.created_at,
  };
}

/** What the score knows about the farmer. Membership counts once the collective's registration is verified. */
export const farmerProfile = (r: FarmerRow, collective?: CollectiveRow | null) => ({
  bvnVerified: !!r.bvn_verified,
  trained: !!r.trained,
  cooperative: collective?.status === "VERIFIED",
  priorOnTimeLoans: r.prior_on_time,
});

/** The collectives of a set of rows, keyed by id. */
export async function collectivesOf(ids: (string | null | undefined)[]) {
  return byKey(await fetchIn<CollectiveRow>("collectives", "id", uniq(ids)), "id");
}

export function journalEntries(rows: { id: number; kind: JournalEntry["kind"]; memo: string; postings: unknown; created_at: string }[]) {
  return rows.map((r) => ({ id: r.id, kind: r.kind, memo: r.memo, postings: json<JournalEntry["postings"]>(r.postings) ?? [], createdAt: r.created_at }));
}

/** What a loan's ledger says: still owed, repaid, paid by insurance, and inputs delivered. */
export function loanMoney(loanId: string, j: JournalEntry[]) {
  const loanAcc = accounts.loan(loanId);
  const outstanding = balanceOf(loanAcc, j);
  const creditTo = (kinds: JournalEntry["kind"][]) =>
    j.filter((e) => kinds.includes(e.kind)).reduce((s, e) => s + e.postings.filter((p) => p.account === loanAcc).reduce((a, p) => a + p.credit, 0), 0);
  const disbursed = j
    .filter((e) => e.kind === "VOUCHER_REDEEMED")
    .reduce((s, e) => s + e.postings.filter((p) => p.account === loanAcc).reduce((a, p) => a + p.debit, 0), 0);
  return { outstanding, repaid: creditTo(["REPAYMENT"]), insurancePaid: creditTo(["INSURANCE_CLAIM"]), disbursed };
}

export async function journalFor(loanId: string) {
  return journalEntries(await all("SELECT * FROM journal WHERE loan_id = ? ORDER BY id", loanId));
}
export async function moneyOf(loanId: string) {
  return loanMoney(loanId, await journalFor(loanId));
}

/* ── Related rows for a batch of DTOs ───────────────────────────────────── */

interface Related {
  farmers: Map<string, FarmerRow>;
  farms: Map<string, FarmRow>;
  latestApp: Map<string, ApplicationRow>;
  latestLoan: Map<string, LoanRow>;
  loanOfApp: Map<string, string>;
  vouchers: Map<string, VoucherRow[]>;
  journals: Map<string, ReturnType<typeof journalEntries>>;
  dealers: Map<string, DealerRow>;
  analyses: Map<string, { id: string; status: string; source: string }>;
  loans: Map<string, LoanRow>;
  collectives: Map<string, CollectiveRow>;
  land: Map<string, LandRow>;
}

async function related(o: {
  farmerIds?: string[];
  farmIds?: string[];
  loanIds?: string[];
  appIds?: string[];
  dealerIds?: string[];
  analysisIds?: string[];
  collectiveIds?: (string | null)[];
}): Promise<Related> {
  const farmIds = uniq(o.farmIds ?? []);
  const loanIds = uniq(o.loanIds ?? []);
  const [farms, latestApps, latestLoans, loansOfApps, vouchers, journal, analyses, loans, land] = await Promise.all([
    fetchIn<FarmRow>("farms", "id", farmIds),
    farmIds.length
      ? all<ApplicationRow>(`SELECT DISTINCT ON (farm_id) * FROM applications WHERE ${inList("farm_id")} ORDER BY farm_id, created_at DESC`, JSON.stringify(farmIds))
      : Promise.resolve([] as ApplicationRow[]),
    farmIds.length
      ? all<LoanRow>(`SELECT DISTINCT ON (farm_id) * FROM loans WHERE ${inList("farm_id")} ORDER BY farm_id, created_at DESC`, JSON.stringify(farmIds))
      : Promise.resolve([] as LoanRow[]),
    o.appIds?.length ? all<{ id: string; application_id: string }>(`SELECT id, application_id FROM loans WHERE ${inList("application_id")}`, JSON.stringify(uniq(o.appIds))) : Promise.resolve([]),
    fetchIn<VoucherRow>("vouchers", "loan_id", loanIds, "ORDER BY tranche"),
    fetchIn<{ id: number; loan_id: string; kind: JournalEntry["kind"]; memo: string; postings: unknown; created_at: string }>("journal", "loan_id", loanIds, "ORDER BY id"),
    o.analysisIds?.length ? all<{ id: string; status: string; source: string }>(`SELECT id, status, source FROM analyses WHERE ${inList("id")}`, JSON.stringify(uniq(o.analysisIds))) : Promise.resolve([]),
    fetchIn<LoanRow>("loans", "id", loanIds),
    // Each field's live land evidence, or its latest rejected one.
    farmIds.length
      ? all<LandRow>(
          `SELECT DISTINCT ON (farm_id) * FROM land_records WHERE ${inList("farm_id")} AND status <> 'REPLACED'
           ORDER BY farm_id, (status IN ('SUBMITTED','VERIFIED')) DESC, captured_at DESC`,
          JSON.stringify(farmIds),
        )
      : Promise.resolve([] as LandRow[]),
  ]);
  const farmerIds = uniq([...(o.farmerIds ?? []), ...farms.map((f) => f.farmer_id)]);
  const dealerIds = uniq([...(o.dealerIds ?? []), ...vouchers.map((v) => v.dealer_id)]);
  const named = uniq([...(o.collectiveIds ?? []), ...loans.map((l) => l.collective_id)]);
  const [farmers, dealers, collectiveRows] = await Promise.all([
    fetchIn<FarmerRow>("farmers", "id", farmerIds),
    fetchIn<DealerRow>("dealers", "id", dealerIds),
    // The collectives named here and those of the farmers, in the same round trip as the farmers.
    farmerIds.length || named.length
      ? all<CollectiveRow>(
          `SELECT * FROM collectives WHERE ${inList("id")} OR id IN (SELECT collective_id FROM farmers WHERE ${inList("id")})`,
          JSON.stringify(named),
          JSON.stringify(farmerIds),
        )
      : Promise.resolve([] as CollectiveRow[]),
  ]);
  const collectives = byKey(collectiveRows, "id");
  const journals = new Map<string, ReturnType<typeof journalEntries>>();
  for (const [loanId, rows] of groupBy(journal, "loan_id")) journals.set(loanId, journalEntries(rows));
  return {
    farmers: byKey(farmers, "id"),
    farms: byKey(farms, "id"),
    latestApp: byKey(latestApps, "farm_id"),
    latestLoan: byKey(latestLoans, "farm_id"),
    loanOfApp: new Map(loansOfApps.map((l) => [l.application_id, l.id])),
    vouchers: groupBy(vouchers, "loan_id"),
    journals,
    dealers: byKey(dealers, "id"),
    analyses: byKey(analyses, "id"),
    loans: byKey(loans, "id"),
    collectives,
    land: byKey(land, "farm_id"),
  };
}

const farmerOf = (rel: Related, farmerId: string) => {
  const f = rel.farmers.get(farmerId);
  return f ? farmerDto(f, f.collective_id ? rel.collectives.get(f.collective_id) : null) : null;
};

/* ── Farms ─────────────────────────────────────────────────────────────── */

function farmShape(r: FarmRow, rel: Related) {
  const policy = getPolicy();
  const farmer = rel.farmers.get(r.farmer_id);
  const app = rel.latestApp.get(r.id);
  const loan = rel.latestLoan.get(r.id);
  return {
    id: r.id,
    name: r.name,
    farmerId: r.farmer_id,
    farmerName: farmer ? `${farmer.first_name} ${farmer.last_name}` : null,
    crop: r.crop,
    cropLabel: policy.crops[r.crop]?.label ?? r.crop,
    plantingMonth: r.planting_month ?? policy.crops[r.crop]?.plantMonth ?? null,
    areaHa: r.area_ha,
    lng: r.lng,
    lat: r.lat,
    place: r.place,
    state: r.state,
    tenure: r.tenure,
    mapMethod: r.map_method,
    polygon: json<Polygon>(r.polygon)!,
    analysisId: r.analysis_id,
    createdAt: r.created_at,
    application: app
      ? { id: app.id, status: app.status, score: app.score, band: app.band, decision: app.decision, ghost: !!app.ghost, seasonYear: app.season_year }
      : null,
    loan: loan ? { id: loan.id, state: loan.state, health: loan.health, principal: loan.principal } : null,
    land: rel.land.has(r.id) ? landDto(rel.land.get(r.id)!) : null,
  };
}

export async function farmDtos(rows: FarmRow[]) {
  const rel = await related({ farmIds: rows.map((r) => r.id), farmerIds: rows.map((r) => r.farmer_id) });
  return rows.map((r) => farmShape(r, rel));
}
export const farmDto = async (r: FarmRow) => (await farmDtos([r]))[0];

/* ── Vouchers ──────────────────────────────────────────────────────────── */

function voucherShape(v: VoucherRow, rel: Related) {
  const dealer = v.dealer_id ? rel.dealers.get(v.dealer_id) : undefined;
  const loan = rel.loans.get(v.loan_id);
  const farmer = loan ? rel.farmers.get(loan.farmer_id) : undefined;
  return {
    code: v.code,
    loanId: v.loan_id,
    tranche: v.tranche,
    amount: v.amount,
    items: json<VoucherItem[]>(v.items) ?? [],
    status: v.status,
    dealerId: v.dealer_id,
    dealerName: dealer?.name ?? null,
    issuedAt: v.issued_at,
    expiresAt: v.expires_at,
    redeemedAt: v.redeemed_at,
    settledAt: v.settled_at,
    farmerName: farmer ? `${farmer.first_name} ${farmer.last_name}` : null,
    farmerPhoneMasked: farmer ? maskPhone(farmer.phone) : null,
    crop: loan?.crop ?? null,
  };
}

export async function voucherDtos(rows: VoucherRow[]) {
  const loanIds = uniq(rows.map((v) => v.loan_id));
  const loans = await fetchIn<LoanRow>("loans", "id", loanIds);
  const rel = await related({ dealerIds: rows.map((v) => v.dealer_id ?? ""), farmerIds: loans.map((l) => l.farmer_id) });
  rel.loans = byKey(loans, "id");
  return rows.map((v) => voucherShape(v, rel));
}
export const voucherDto = async (v: VoucherRow) => (await voucherDtos([v]))[0];

/* ── Loans ─────────────────────────────────────────────────────────────── */

function loanShape(l: LoanRow, rel: Related) {
  const farm = rel.farms.get(l.farm_id);
  const farmer = rel.farmers.get(l.farmer_id);
  const journal = rel.journals.get(l.id) ?? [];
  const vouchers = (rel.vouchers.get(l.id) ?? []).map((v) => voucherShape(v, rel));
  return {
    id: l.id,
    applicationId: l.application_id,
    state: l.state,
    crop: l.crop,
    cropLabel: getPolicy().crops[l.crop]?.label ?? l.crop,
    companionCrop: l.companion_crop,
    companionLabel: l.companion_crop ? (getPolicy().crops[l.companion_crop]?.label ?? l.companion_crop) : null,
    principal: l.principal,
    interest: l.interest,
    insurance: l.insurance,
    total: l.total,
    tranche1: l.tranche1,
    tranche2: l.tranche2,
    ...loanMoney(l.id, journal),
    seasonYear: l.season_year,
    plantingDate: l.planting_date,
    dueDate: l.due_date,
    paymentRef: l.payment_ref,
    health: l.health,
    monitor: json<MonitorResult>(l.monitor),
    monitoredAt: l.monitored_at,
    createdAt: l.created_at,
    updatedAt: l.updated_at,
    farm: farm ? farmShape(farm, rel) : null,
    farmer: farmer ? farmerOf(rel, farmer.id) : null,
    collective: collectiveRef(l.collective_id ? rel.collectives.get(l.collective_id) : null),
    vouchers,
  };
}

export async function loanDtos(rows: LoanRow[]) {
  const rel = await related({
    farmIds: rows.map((l) => l.farm_id),
    farmerIds: rows.map((l) => l.farmer_id),
    loanIds: rows.map((l) => l.id),
    collectiveIds: rows.map((l) => l.collective_id),
  });
  for (const l of rows) rel.loans.set(l.id, l);
  return rows.map((l) => loanShape(l, rel));
}

/** One loan with its ledger, alerts, history and settlement records. */
export async function loanDetail(l: LoanRow) {
  const [base] = await loanDtos([l]);
  const [alerts, events, repayments, payouts] = await Promise.all([
    all("SELECT * FROM alerts WHERE loan_id = ? ORDER BY created_at DESC", l.id),
    all(
      "SELECT e.*, p.full_name AS actor_name FROM events e LEFT JOIN profiles p ON p.id = e.actor WHERE (e.entity = 'loan' AND e.entity_id = ?) OR (e.entity = 'application' AND e.entity_id = ?) ORDER BY e.id DESC LIMIT 60",
      l.id,
      l.application_id,
    ),
    all("SELECT r.*, p.full_name AS recorded_by_name FROM repayments r LEFT JOIN profiles p ON p.id = r.recorded_by WHERE r.loan_id = ? ORDER BY r.created_at", l.id),
    all("SELECT * FROM payouts WHERE loan_id = ? ORDER BY created_at", l.id),
  ]);
  return { ...base, journal: await journalFor(l.id), alerts, events, repayments, payouts };
}

/* ── Applications ──────────────────────────────────────────────────────── */

function applicationShape(a: ApplicationRow, rel: Related) {
  const farm = rel.farms.get(a.farm_id);
  const farmer = rel.farmers.get(a.farmer_id);
  const analysis = a.analysis_id ? rel.analyses.get(a.analysis_id) : undefined;
  return {
    id: a.id,
    status: a.status,
    seasonYear: a.season_year,
    crop: a.crop,
    cropLabel: getPolicy().crops[a.crop]?.label ?? a.crop,
    companionCrop: a.companion_crop,
    companionLabel: a.companion_crop ? (getPolicy().crops[a.companion_crop]?.label ?? a.companion_crop) : null,
    plantingMonth: a.planting_month,
    score: a.score,
    band: a.band,
    decision: a.decision,
    ghost: !!a.ghost,
    offer: json<Offer>(a.offer),
    officerNote: a.officer_note,
    decidedAt: a.decided_at,
    otpPending: !!a.otp_hash && !!a.otp_expires && a.otp_expires > new Date().toISOString(),
    // A signed paper consent form an agent captured, waiting for an officer to confirm it.
    consentForm: a.consent_form_ref ? { ref: a.consent_form_ref, by: a.consent_form_by, at: a.consent_form_at } : null,
    createdAt: a.created_at,
    analysisId: a.analysis_id,
    analysisStatus: analysis?.status ?? null,
    analysisSource: analysis?.source ?? null,
    loanId: rel.loanOfApp.get(a.id) ?? null,
    farm: farm ? farmShape(farm, rel) : null,
    farmer: farmer ? farmerOf(rel, farmer.id) : null,
    // The borrower of record: the collective that applied for its member.
    collective: collectiveRef(a.collective_id ? rel.collectives.get(a.collective_id) : null),
  };
}

export async function applicationDtos(rows: ApplicationRow[]) {
  const rel = await related({
    farmIds: rows.map((a) => a.farm_id),
    farmerIds: rows.map((a) => a.farmer_id),
    appIds: rows.map((a) => a.id),
    analysisIds: rows.map((a) => a.analysis_id ?? ""),
    collectiveIds: rows.map((a) => a.collective_id),
  });
  return rows.map((a) => applicationShape(a, rel));
}

export async function applicationDetail(a: ApplicationRow) {
  const [[base], events, formBy, readiness] = await Promise.all([
    applicationDtos([a]),
    all(
      "SELECT e.*, p.full_name AS actor_name FROM events e LEFT JOIN profiles p ON p.id = e.actor WHERE e.entity = 'application' AND e.entity_id = ? ORDER BY e.id DESC",
      a.id,
    ),
    a.consent_form_by ? one<{ full_name: string }>("SELECT full_name FROM profiles WHERE id = ?", a.consent_form_by) : Promise.resolve(undefined),
    // What still has to hold before the offer can become a loan.
    ["APPROVED", "REVIEW"].includes(a.status) ? loanReadiness(a) : Promise.resolve(null),
  ]);
  return {
    ...base,
    consentForm: base.consentForm ? { ...base.consentForm, byName: formBy?.full_name ?? null } : null,
    assessment: json(a.assessment),
    readiness,
    events,
  };
}

/* ── Dealers ───────────────────────────────────────────────────────────── */

export async function dealerDtos(rows: DealerRow[]) {
  const ids = rows.map((d) => d.id);
  const stats = ids.length
    ? await all<{ dealer_id: string; n: number; total: number; pending: number }>(
        `SELECT v.dealer_id, COUNT(*)::int n, COALESCE(SUM(v.amount),0)::bigint total,
           COALESCE(SUM(CASE WHEN p.status = 'PENDING' THEN p.amount ELSE 0 END),0)::bigint pending
         FROM vouchers v LEFT JOIN payouts p ON p.voucher_code = v.code
         WHERE v.status = 'REDEEMED' AND ${inList("v.dealer_id")} GROUP BY v.dealer_id`,
        JSON.stringify(ids),
      )
    : [];
  const s = byKey(stats, "dealer_id");
  return rows.map((d) => ({
    id: d.id,
    name: d.name,
    owner: d.owner,
    phone: d.phone,
    address: d.address,
    state: d.state,
    lng: d.lng,
    lat: d.lat,
    bankName: d.bank_name,
    accountNo: d.account_no,
    accountNoMasked: d.account_no ? `••••••${d.account_no.slice(-4)}` : null,
    accountName: d.account_name,
    active: d.active,
    vouchersRedeemed: s.get(d.id)?.n ?? 0,
    valueRedeemed: s.get(d.id)?.total ?? 0,
    payoutsPending: s.get(d.id)?.pending ?? 0,
  }));
}
export const dealerDto = async (d: DealerRow) => (await dealerDtos([d]))[0];
