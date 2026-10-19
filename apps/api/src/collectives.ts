// Collectives and land evidence.
//
// Farmers don't borrow alone. A registered cooperative society, farmers' association or aggregator company
// applies for its members and is the borrower of record: it confirms which member farms which field, and one
// member's arrears hold back every member's next loan until the collective clears them. Each field also needs
// the paper that shows the member may farm it (a certificate of occupancy, a customary right, a village head's
// allocation, a family head's letter or a lease), captured by a field agent and checked by a loan officer
// before any loan on that field opens.
import { LOAN_OPEN_STATES, type Offer } from "@skyscore/engine";
import { all, businessDate, json, lagosDate, logEvent, now, one, run, tx } from "./db.ts";
import { getPolicy } from "./policy.ts";
import { sendSms } from "./providers/sms.ts";
import { ApiError, conflict, id, naira, notFound } from "./util.ts";
import type { ApplicationRow, FarmRow, FarmerRow } from "./views.ts";

export type CollectiveKind = "COOPERATIVE" | "ASSOCIATION" | "COMPANY";
export type CollectiveStatus = "PENDING" | "VERIFIED" | "SUSPENDED";

export interface CollectiveRow {
  id: string;
  name: string;
  kind: CollectiveKind;
  registrar: string | null;
  reg_no: string | null;
  registered_on: string | null;
  cvn: string | null;
  members_declared: number | null;
  state: string | null;
  lga: string | null;
  address: string | null;
  chair_name: string | null;
  chair_phone: string | null;
  secretary_name: string | null;
  secretary_phone: string | null;
  bank_name: string | null;
  account_no: string | null;
  account_name: string | null;
  offtaker: string | null;
  status: CollectiveStatus;
  status_note: string | null;
  created_by: string | null;
  verified_by: string | null;
  verified_at: string | null;
  created_at: string;
  updated_at: string;
}

export const KIND_LABEL: Record<CollectiveKind, string> = {
  COOPERATIVE: "Cooperative society",
  ASSOCIATION: "Farmers' association",
  COMPANY: "Aggregator company",
};

const OPEN = `('${LOAN_OPEN_STATES.join("','")}')`;
const fmtDate = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const members = (n: number) => `${n} member${n === 1 ? "" : "s"}`;
const sameName = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");
/** "a", "a and b", "a, b and c". */
const listed = (xs: string[]) => (xs.length < 2 ? xs.join("") : `${xs.slice(0, -1).join(", ")} and ${xs[xs.length - 1]}`);

export async function getCollective(collectiveId: string) {
  const c = await one<CollectiveRow>("SELECT * FROM collectives WHERE id = ?", collectiveId);
  if (!c) throw notFound("Collective");
  return c;
}

export function collectiveDto(c: CollectiveRow) {
  return {
    id: c.id,
    name: c.name,
    kind: c.kind,
    kindLabel: KIND_LABEL[c.kind],
    registrar: c.registrar,
    regNo: c.reg_no,
    registeredOn: c.registered_on,
    cvn: c.cvn,
    membersDeclared: c.members_declared,
    state: c.state,
    lga: c.lga,
    address: c.address,
    chairName: c.chair_name,
    chairPhone: c.chair_phone,
    secretaryName: c.secretary_name,
    secretaryPhone: c.secretary_phone,
    bankName: c.bank_name,
    accountNo: c.account_no,
    accountName: c.account_name,
    offtaker: c.offtaker,
    status: c.status,
    statusNote: c.status_note,
    verifiedAt: c.verified_at,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  };
}

/** The short form carried on farmers, applications and loans. */
export const collectiveRef = (c: CollectiveRow | undefined | null) => (c ? { id: c.id, name: c.name, kind: c.kind, status: c.status } : null);

/* ── Where a collective stands ─────────────────────────────────────────── */

// What is still owed on a loan: everything repayable, less repayments and insurance payouts.
const OWED_JOINS = `
  LEFT JOIN (SELECT loan_id, SUM(amount) paid, MAX(created_at) last_paid FROM repayments GROUP BY loan_id) rp ON rp.loan_id = l.id
  LEFT JOIN (SELECT loan_id, SUM(amount) claimed FROM payouts WHERE kind = 'INSURANCE_CLAIM' GROUP BY loan_id) ic ON ic.loan_id = l.id`;
const OWED = "GREATEST(l.total - COALESCE(rp.paid, 0) - COALESCE(ic.claimed, 0), 0)";

export interface Standing {
  /** What the members owe or have been promised on open loans. */
  exposure: number;
  openLoans: number;
  arrears: { loanId: string; farmerId: string; name: string; dueDate: string; owed: number }[];
  closedLoans: number;
  repaidLoans: number;
  onTimeLoans: number;
  lent: number;
}

export async function standing(collectiveId: string): Promise<Standing> {
  const [book, arrears, closed] = await Promise.all([
    one<{ exposure: number; open_loans: number; lent: number }>(
      `SELECT COALESCE(SUM(${OWED}) FILTER (WHERE l.state IN ${OPEN}), 0)::bigint exposure,
              COUNT(*) FILTER (WHERE l.state IN ${OPEN})::int open_loans,
              COALESCE(SUM(l.principal), 0)::bigint lent
         FROM loans l ${OWED_JOINS} WHERE l.collective_id = ?`,
      collectiveId,
    ),
    all<{ loan_id: string; farmer_id: string; name: string; due_date: string; owed: number }>(
      `SELECT l.id loan_id, l.farmer_id, f.first_name || ' ' || f.last_name AS name, l.due_date, ${OWED}::bigint owed
         FROM loans l JOIN farmers f ON f.id = l.farmer_id ${OWED_JOINS}
        WHERE l.collective_id = ? AND l.state = 'DEFAULTED' ORDER BY l.due_date`,
      collectiveId,
    ),
    all<{ state: string; due_date: string; last_paid: string | null }>(
      `SELECT l.state, l.due_date, rp.last_paid FROM loans l ${OWED_JOINS} WHERE l.collective_id = ? AND l.state IN ('REPAID','DEFAULTED')`,
      collectiveId,
    ),
  ]);
  const repaid = closed.filter((c) => c.state === "REPAID");
  return {
    exposure: book?.exposure ?? 0,
    openLoans: book?.open_loans ?? 0,
    lent: book?.lent ?? 0,
    arrears: arrears.map((a) => ({ loanId: a.loan_id, farmerId: a.farmer_id, name: a.name, dueDate: a.due_date, owed: a.owed })),
    closedLoans: closed.length,
    repaidLoans: repaid.length,
    onTimeLoans: repaid.filter((c) => c.last_paid && lagosDate(c.last_paid) <= c.due_date).length,
  };
}

/** Collectives with their book, for the console list. */
export async function listCollectives() {
  const rows = await all<CollectiveRow & { members: number; women: number; open_loans: number; exposure: number; in_arrears: number; arrears: number; closed: number; repaid: number; lent: number; land_waiting: number }>(`
    WITH m AS (
      SELECT collective_id, COUNT(*)::int members, COUNT(*) FILTER (WHERE gender = 'female')::int women
        FROM farmers WHERE collective_id IS NOT NULL GROUP BY collective_id
    ), b AS (
      SELECT l.collective_id,
             COUNT(*) FILTER (WHERE l.state IN ${OPEN})::int open_loans,
             COALESCE(SUM(${OWED}) FILTER (WHERE l.state IN ${OPEN}), 0)::bigint exposure,
             COUNT(*) FILTER (WHERE l.state = 'DEFAULTED')::int in_arrears,
             COALESCE(SUM(${OWED}) FILTER (WHERE l.state = 'DEFAULTED'), 0)::bigint arrears,
             COUNT(*) FILTER (WHERE l.state IN ('REPAID','DEFAULTED'))::int closed,
             COUNT(*) FILTER (WHERE l.state = 'REPAID')::int repaid,
             COALESCE(SUM(l.principal), 0)::bigint lent
        FROM loans l ${OWED_JOINS} WHERE l.collective_id IS NOT NULL GROUP BY l.collective_id
    ), w AS (
      SELECT f.collective_id, COUNT(*)::int land_waiting
        FROM land_records r JOIN farms fm ON fm.id = r.farm_id JOIN farmers f ON f.id = fm.farmer_id
       WHERE r.status = 'SUBMITTED' AND f.collective_id IS NOT NULL GROUP BY f.collective_id
    )
    SELECT c.*, COALESCE(m.members, 0) members, COALESCE(m.women, 0) women, COALESCE(b.open_loans, 0) open_loans, COALESCE(b.exposure, 0) exposure,
           COALESCE(b.in_arrears, 0) in_arrears, COALESCE(b.arrears, 0) arrears, COALESCE(b.closed, 0) closed, COALESCE(b.repaid, 0) repaid,
           COALESCE(b.lent, 0) lent, COALESCE(w.land_waiting, 0) land_waiting
      FROM collectives c LEFT JOIN m ON m.collective_id = c.id LEFT JOIN b ON b.collective_id = c.id LEFT JOIN w ON w.collective_id = c.id
     ORDER BY CASE c.status WHEN 'VERIFIED' THEN 0 WHEN 'PENDING' THEN 1 ELSE 2 END, c.name`);
  return rows.map((r) => ({
    ...collectiveDto(r),
    members: r.members,
    women: r.women,
    openLoans: r.open_loans,
    exposure: r.exposure,
    membersInArrears: r.in_arrears,
    arrears: r.arrears,
    closedLoans: r.closed,
    repaidLoans: r.repaid,
    lent: r.lent,
    landWaiting: r.land_waiting,
  }));
}

/** One collective: registration, executives, book, members and history. */
export async function collectiveDetail(collectiveId: string) {
  const c = await getCollective(collectiveId);
  const [s, people, events] = await Promise.all([
    standing(c.id),
    all<{
      id: string;
      first_name: string;
      last_name: string;
      gender: string | null;
      birth_year: number | null;
      phone: string;
      member_role: string;
      joined_at: string | null;
      fields: number;
      hectares: number;
      land_verified: number;
      land_waiting: number;
      loan_id: string | null;
      loan_state: string | null;
      health: string | null;
      prior_on_time: number;
    }>(
      `SELECT f.id, f.first_name, f.last_name, f.gender, f.birth_year, f.phone, f.member_role, f.joined_at, f.prior_on_time,
              COALESCE(fs.fields, 0) fields, COALESCE(fs.hectares, 0)::float8 hectares,
              COALESCE(fs.land_verified, 0) land_verified, COALESCE(fs.land_waiting, 0) land_waiting,
              ll.id loan_id, ll.state loan_state, ll.health
         FROM farmers f
         LEFT JOIN LATERAL (
           SELECT COUNT(*)::int fields, SUM(fm.area_ha) hectares,
                  COUNT(*) FILTER (WHERE r.status = 'VERIFIED')::int land_verified,
                  COUNT(*) FILTER (WHERE r.status = 'SUBMITTED')::int land_waiting
             FROM farms fm LEFT JOIN land_records r ON r.farm_id = fm.id AND r.status IN ('SUBMITTED','VERIFIED')
            WHERE fm.farmer_id = f.id
         ) fs ON true
         LEFT JOIN LATERAL (SELECT id, state, health FROM loans WHERE farmer_id = f.id ORDER BY created_at DESC LIMIT 1) ll ON true
        WHERE f.collective_id = ?
        ORDER BY CASE f.member_role WHEN 'CHAIR' THEN 0 WHEN 'SECRETARY' THEN 1 WHEN 'TREASURER' THEN 2 ELSE 3 END, f.last_name, f.first_name`,
      c.id,
    ),
    all(
      "SELECT e.*, p.full_name AS actor_name FROM events e LEFT JOIN profiles p ON p.id = e.actor WHERE e.entity = 'collective' AND e.entity_id = ? ORDER BY e.id DESC LIMIT 60",
      c.id,
    ),
  ]);
  const verifiedBy = c.verified_by ? await one<{ full_name: string }>("SELECT full_name FROM profiles WHERE id = ?", c.verified_by) : null;
  const year = Number(businessDate().slice(0, 4));
  return {
    ...collectiveDto(c),
    verifiedByName: verifiedBy?.full_name ?? null,
    createdBy: c.created_by,
    book: { ...s, limit: getPolicy().lending.collective.maxExposure },
    members: people.map((p) => ({
      id: p.id,
      name: `${p.first_name} ${p.last_name}`,
      gender: p.gender,
      age: p.birth_year ? year - p.birth_year : null,
      phone: p.phone,
      role: p.member_role,
      joinedAt: p.joined_at,
      fields: p.fields,
      hectares: Math.round(p.hectares * 100) / 100,
      landVerified: p.land_verified,
      landWaiting: p.land_waiting,
      repaidOnTime: p.prior_on_time,
      latestLoan: p.loan_id ? { id: p.loan_id, state: p.loan_state, health: p.health } : null,
    })),
    events,
  };
}

/* ── Registering and verifying collectives ─────────────────────────────── */

export interface CollectiveInput {
  name: string;
  kind: CollectiveKind;
  registrar?: string | null;
  regNo?: string | null;
  registeredOn?: string | null;
  cvn?: string | null;
  membersDeclared?: number | null;
  state: string;
  lga?: string | null;
  address?: string | null;
  chairName?: string | null;
  chairPhone?: string | null;
  secretaryName?: string | null;
  secretaryPhone?: string | null;
  bankName?: string | null;
  accountNo?: string | null;
  accountName?: string | null;
  offtaker?: string | null;
}

/** Fields that identify a registered body: changing any of them on a verified collective means checking it again. */
const REGISTRATION: (keyof CollectiveInput)[] = ["name", "kind", "registrar", "regNo", "registeredOn", "cvn"];

async function checkInput(b: CollectiveInput, selfId: string | null) {
  const min = getPolicy().lending.collective.minMembers;
  if (b.kind === "COOPERATIVE" && b.membersDeclared != null && b.membersDeclared < min)
    throw new ApiError(422, `A registered cooperative has at least ${min} members (Nigerian Co-operative Societies Act).`);
  if (b.registeredOn && b.registeredOn > businessDate()) throw new ApiError(422, "The registration date can't be in the future.");
  if (b.chairName && b.secretaryName && sameName(b.chairName, b.secretaryName)) throw new ApiError(422, "The chair and the secretary must be two different people.");
  if (b.regNo) {
    const taken = await one<{ id: string; name: string }>("SELECT id, name FROM collectives WHERE kind = ? AND lower(reg_no) = lower(?) AND id <> ?", b.kind, b.regNo, selfId ?? "");
    if (taken) throw conflict(`Registration number ${b.regNo} already belongs to ${taken.name}.`);
  }
  const named = await one<{ id: string }>(
    "SELECT id FROM collectives WHERE lower(name) = lower(?) AND coalesce(lower(state), '') = coalesce(lower(?), '') AND id <> ?",
    b.name,
    b.state ?? null,
    selfId ?? "",
  );
  if (named) throw conflict(`${b.name} is already registered in ${b.state}.`);
}

const blank = (v: string | null | undefined) => (v?.trim() ? v.trim() : null);

export async function createCollective(b: CollectiveInput, actorId: string) {
  await checkInput(b, null);
  const cid = id("col");
  const at = now();
  await tx(async () => {
    await run(
      `INSERT INTO collectives(id, name, kind, registrar, reg_no, registered_on, cvn, members_declared, state, lga, address, chair_name, chair_phone,
         secretary_name, secretary_phone, bank_name, account_no, account_name, offtaker, status, created_by, created_at, updated_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      cid,
      b.name.trim(),
      b.kind,
      blank(b.registrar),
      blank(b.regNo),
      b.registeredOn ?? null,
      blank(b.cvn),
      b.membersDeclared ?? null,
      blank(b.state),
      blank(b.lga),
      blank(b.address),
      blank(b.chairName),
      blank(b.chairPhone),
      blank(b.secretaryName),
      blank(b.secretaryPhone),
      blank(b.bankName),
      blank(b.accountNo),
      blank(b.accountName),
      blank(b.offtaker),
      "PENDING",
      actorId,
      at,
      at,
    );
    await logEvent("collective", cid, "REGISTERED", `${b.name.trim()} registered as a ${KIND_LABEL[b.kind].toLowerCase()}; waiting for an officer to verify its registration.`, actorId);
  });
  return getCollective(cid);
}

const COLUMN: Record<keyof CollectiveInput, keyof CollectiveRow> = {
  name: "name",
  kind: "kind",
  registrar: "registrar",
  regNo: "reg_no",
  registeredOn: "registered_on",
  cvn: "cvn",
  membersDeclared: "members_declared",
  state: "state",
  lga: "lga",
  address: "address",
  chairName: "chair_name",
  chairPhone: "chair_phone",
  secretaryName: "secretary_name",
  secretaryPhone: "secretary_phone",
  bankName: "bank_name",
  accountNo: "account_no",
  accountName: "account_name",
  offtaker: "offtaker",
};

export async function updateCollective(collectiveId: string, patch: Partial<CollectiveInput>, actorId: string) {
  const c = await getCollective(collectiveId);
  const keys = (Object.keys(patch) as (keyof CollectiveInput)[]).filter((k) => patch[k] !== undefined && k in COLUMN);
  if (!keys.length) return c;
  const merged = Object.fromEntries((Object.keys(COLUMN) as (keyof CollectiveInput)[]).map((k) => [k, k in patch && patch[k] !== undefined ? patch[k] : c[COLUMN[k]]])) as unknown as CollectiveInput;
  await checkInput(merged, c.id);
  const changed = keys.filter((k) => (patch[k] ?? null) !== (c[COLUMN[k]] ?? null));
  if (!changed.length) return c;
  // A verified collective whose registration details change is checked again before its members borrow.
  const recheck = c.status === "VERIFIED" && changed.some((k) => REGISTRATION.includes(k));
  const sets = changed.map((k) => `${COLUMN[k]} = ?`);
  const values = changed.map((k) => {
    const v = patch[k];
    return typeof v === "string" ? blank(v) : (v ?? null);
  });
  await tx(async () => {
    await run(
      `UPDATE collectives SET ${[...sets, "updated_at = ?", ...(recheck ? ["status = 'PENDING'", "status_note = ?", "verified_by = NULL", "verified_at = NULL"] : [])].join(", ")} WHERE id = ?`,
      ...values,
      now(),
      ...(recheck ? ["Registration details changed; an officer checks them again."] : []),
      c.id,
    );
    await logEvent(
      "collective",
      c.id,
      "UPDATED",
      `${changed.map((k) => COLUMN[k].replace(/_/g, " ")).join(", ")} changed${recheck ? "; registration to be verified again" : ""}.`,
      actorId,
    );
  });
  return getCollective(c.id);
}

/** An officer verifies a collective's registration from its certificate, or suspends it. */
export async function setCollectiveStatus(collectiveId: string, status: "VERIFIED" | "SUSPENDED", note: string | undefined, actorId: string) {
  const c = await getCollective(collectiveId);
  const text = note?.trim() || null;
  if (status === "VERIFIED") {
    if (c.status === "VERIFIED") throw conflict(`${c.name} is already verified.`);
    if (c.created_by && c.created_by === actorId) throw conflict("Someone else must verify a collective you registered.");
    const missing = [
      !c.registrar && "who registered it",
      !c.reg_no && "its registration number",
      !c.chair_name && !c.secretary_name && "its chair or secretary",
      c.kind === "COOPERATIVE" && !c.members_declared && "how many members it has",
    ].filter((x): x is string => !!x);
    if (missing.length) throw new ApiError(422, `Record ${listed(missing)} before verifying ${c.name}.`);
    const min = getPolicy().lending.collective.minMembers;
    if (c.kind === "COOPERATIVE" && (c.members_declared ?? 0) < min) throw new ApiError(422, `A registered cooperative has at least ${min} members.`);
  } else {
    if (c.status === "SUSPENDED") throw conflict(`${c.name} is already suspended.`);
    if (!text) throw new ApiError(422, "Say why the collective is suspended.");
  }
  await tx(async () => {
    if (status === "VERIFIED")
      await run("UPDATE collectives SET status = 'VERIFIED', status_note = ?, verified_by = ?, verified_at = ?, updated_at = ? WHERE id = ?", text, actorId, now(), now(), c.id);
    else await run("UPDATE collectives SET status = 'SUSPENDED', status_note = ?, updated_at = ? WHERE id = ?", text, now(), c.id);
    await logEvent(
      "collective",
      c.id,
      status,
      status === "VERIFIED"
        ? `${c.name}'s registration (${c.registrar} ${c.reg_no}) checked and verified${text ? `: ${text}` : "."}`
        : `${c.name} suspended: ${text}. Its members can't apply until it is reinstated.`,
      actorId,
    );
  });
  return getCollective(c.id);
}

/* ── Membership ────────────────────────────────────────────────────────── */

export type MemberRole = "MEMBER" | "CHAIR" | "SECRETARY" | "TREASURER";

/** Put a farmer in a collective (or take them out). A farmer belongs to one collective at a time. */
export async function setMembership(farmerId: string, collectiveId: string | null, role: MemberRole, actorId: string) {
  const farmer = await one<FarmerRow>("SELECT * FROM farmers WHERE id = ?", farmerId);
  if (!farmer) throw notFound("Farmer");
  const to = collectiveId ? await getCollective(collectiveId) : null;
  if (to?.status === "SUSPENDED") throw conflict(`${to.name} is suspended, so it can't take new members.`);
  const moving = !!farmer.collective_id && farmer.collective_id !== collectiveId;
  if (moving) {
    const open = await one<{ state: string }>(`SELECT state FROM loans WHERE farmer_id = ? AND collective_id = ? AND state IN ${OPEN} LIMIT 1`, farmer.id, farmer.collective_id);
    if (open) throw conflict(`${farmer.first_name} still has an open loan through their collective. They can move once it is repaid.`);
  }
  const name = `${farmer.first_name} ${farmer.last_name}`;
  await tx(async () => {
    await run(
      "UPDATE farmers SET collective_id = ?, member_role = ?, joined_at = ? WHERE id = ?",
      to?.id ?? null,
      to ? role : "MEMBER",
      to ? (farmer.collective_id === to.id ? (farmer.joined_at ?? businessDate()) : businessDate()) : null,
      farmer.id,
    );
    // The old collective vouched for these fields; the new one has to vouch for them again.
    if (moving)
      await run(
        "UPDATE land_records SET status = 'REPLACED', note = 'The farmer moved to another collective, which attests the field again.' WHERE status IN ('SUBMITTED','VERIFIED') AND farm_id IN (SELECT id FROM farms WHERE farmer_id = ?)",
        farmer.id,
      );
    if (farmer.collective_id && moving) await logEvent("collective", farmer.collective_id, "MEMBER_LEFT", `${name} left the collective.`, actorId);
    if (to) await logEvent("collective", to.id, farmer.collective_id === to.id ? "MEMBER_ROLE" : "MEMBER_JOINED", `${name} ${farmer.collective_id === to.id ? "is now" : "joined as"} ${role.toLowerCase()}.`, actorId);
    await logEvent("farmer", farmer.id, "COLLECTIVE", to ? `Member of ${to.name} (${role.toLowerCase()}).` : "No longer in a collective.", actorId);
  });
}

/* ── Who may apply, and when a loan may open ───────────────────────────── */

/** A farmer applies through their collective; arrears anywhere in the collective hold everyone back. */
export async function assertCanApply(farmer: FarmerRow) {
  if (!farmer.collective_id)
    throw conflict(`${farmer.first_name} isn't in a collective. Farmers borrow through a registered cooperative, farmers' association or aggregator company: add them to theirs first.`);
  const c = await getCollective(farmer.collective_id);
  if (c.status === "SUSPENDED") throw conflict(`${c.name} is suspended${c.status_note ? ` (${c.status_note})` : ""}. Its members can't apply until an officer reinstates it.`);
  const own = await one<{ n: number }>("SELECT COUNT(*)::int n FROM loans WHERE farmer_id = ? AND state = 'DEFAULTED'", farmer.id);
  if (own?.n) throw conflict(`${farmer.first_name} has an overdue loan. It has to be repaid before a new one.`);
  const s = await standing(c.id);
  if (s.arrears.length) {
    const owed = s.arrears.reduce((a, x) => a + x.owed, 0);
    throw conflict(`${members(s.arrears.length)} of ${c.name} ${s.arrears.length === 1 ? "owes" : "owe"} ${naira(owed)} past the due date. New loans for every member wait until the collective clears it; it can pay on their behalf.`);
  }
  return c;
}

export interface ReadinessCheck {
  key: "collective" | "standing" | "exposure" | "land" | "lease";
  ok: boolean;
  label: string;
  detail: string;
}

/** Everything that must hold before an approved offer becomes a loan and any voucher is issued. */
export async function loanReadiness(app: ApplicationRow): Promise<ReadinessCheck[]> {
  const L = getPolicy().lending;
  const offer = json<Offer>(app.offer);
  const checks: ReadinessCheck[] = [];
  const [c, land] = await Promise.all([
    app.collective_id ? one<CollectiveRow>("SELECT * FROM collectives WHERE id = ?", app.collective_id) : Promise.resolve(undefined),
    liveLand(app.farm_id),
  ]);
  if (!c) {
    checks.push({
      key: "collective",
      ok: false,
      label: "Borrowing collective",
      detail: "No collective applied for this loan. Farmers borrow through a registered cooperative, farmers' association or aggregator company.",
    });
  } else {
    checks.push({
      key: "collective",
      ok: c.status === "VERIFIED",
      label: "Collective verified",
      detail:
        c.status === "VERIFIED"
          ? `${c.name}: registration ${c.reg_no} with ${c.registrar}, checked by an officer.`
          : c.status === "SUSPENDED"
            ? `${c.name} is suspended${c.status_note ? `: ${c.status_note}` : "."}`
            : `${c.name}'s registration hasn't been checked yet. An officer verifies it from the certificate.`,
    });
    const s = await standing(c.id);
    const owed = s.arrears.reduce((a, x) => a + x.owed, 0);
    checks.push({
      key: "standing",
      ok: !s.arrears.length,
      label: "No members in arrears",
      detail: s.arrears.length
        ? `${members(s.arrears.length)} of ${c.name} ${s.arrears.length === 1 ? "owes" : "owe"} ${naira(owed)} past the due date. New loans wait until the collective clears it.`
        : `Every loan in ${c.name} is up to date.`,
    });
    const after = s.exposure + (offer?.totalRepayable ?? 0);
    checks.push({
      key: "exposure",
      ok: after <= L.collective.maxExposure,
      label: "Within the collective's limit",
      detail: `With this loan, ${c.name}'s members would owe ${naira(after)} of the ${naira(L.collective.maxExposure)} a collective may carry.`,
    });
  }
  checks.push({
    key: "land",
    ok: land?.status === "VERIFIED",
    label: "Land evidence checked",
    detail: !land
      ? "No land evidence recorded for this field. The field agent captures the document, the collective's attestation and the boundary witness."
      : land.status === "SUBMITTED"
        ? `${TENURE_LABEL[land.tenure]} from ${land.issued_by} is waiting for an officer to check it.`
        : `${TENURE_LABEL[land.tenure]} from ${land.issued_by}, attested by ${land.attested_by}, checked by an officer.`,
  });
  if (land?.valid_until && offer?.dueDate) {
    const covers = land.valid_until >= offer.dueDate;
    checks.push({
      key: "lease",
      ok: covers,
      label: "Lease covers the season",
      detail: covers
        ? `The lease runs to ${fmtDate(land.valid_until)}, past the ${fmtDate(offer.dueDate)} due date.`
        : `The lease ends on ${fmtDate(land.valid_until)}, before the loan is due on ${fmtDate(offer.dueDate)}. Renew it, or finance a shorter crop.`,
    });
  }
  return checks;
}

export async function assertReady(app: ApplicationRow) {
  const failing = (await loanReadiness(app)).filter((c) => !c.ok);
  if (failing.length) throw conflict(`The loan can't open yet. ${failing.map((c) => c.detail).join(" ")}`);
}

/** Tell the collective's executives that a member is overdue: under joint responsibility it is their problem too. */
export async function warnCollective(collectiveId: string | null, farmerName: string, owed: number) {
  if (!collectiveId) return;
  const c = await one<CollectiveRow>("SELECT * FROM collectives WHERE id = ?", collectiveId);
  if (!c) return;
  for (const phone of new Set([c.chair_phone, c.secretary_phone].filter((p): p is string => !!p)))
    await sendSms(phone, `${c.name}: ${farmerName}'s SkyScore loan is overdue (${naira(owed)}). New loans for all members wait until it is cleared.`, "COLLECTIVE");
}

/* ── Land evidence ─────────────────────────────────────────────────────── */

export type Tenure = "CERTIFICATE_OF_OCCUPANCY" | "CUSTOMARY_RIGHT" | "ALLOCATION_LETTER" | "FAMILY_LAND" | "LEASE" | "COLLECTIVE_LAND";
export const TENURES: Tenure[] = ["CERTIFICATE_OF_OCCUPANCY", "CUSTOMARY_RIGHT", "ALLOCATION_LETTER", "FAMILY_LAND", "LEASE", "COLLECTIVE_LAND"];
export const TENURE_LABEL: Record<Tenure, string> = {
  CERTIFICATE_OF_OCCUPANCY: "Certificate of Occupancy",
  CUSTOMARY_RIGHT: "Customary right of occupancy",
  ALLOCATION_LETTER: "Allocation letter",
  FAMILY_LAND: "Family land letter",
  LEASE: "Lease or rent agreement",
  COLLECTIVE_LAND: "Collective's own land",
};
/** Documents that always carry a number. */
const NUMBERED: Tenure[] = ["CERTIFICATE_OF_OCCUPANCY", "CUSTOMARY_RIGHT"];

export interface LandRow {
  id: string;
  farm_id: string;
  tenure: Tenure;
  document_ref: string | null;
  issued_by: string;
  issued_on: string | null;
  valid_until: string | null;
  holder_name: string;
  holder_relation: string | null;
  holder_consent: boolean;
  attested_by: string;
  boundary_witness: string;
  status: "SUBMITTED" | "VERIFIED" | "REJECTED" | "REPLACED";
  note: string | null;
  captured_by: string | null;
  captured_at: string;
  checked_by: string | null;
  checked_at: string | null;
}

export const liveLand = (farmId: string) => one<LandRow>("SELECT * FROM land_records WHERE farm_id = ? AND status IN ('SUBMITTED','VERIFIED') LIMIT 1", farmId);

export function landDto(r: LandRow, names: Map<string, string> = new Map()) {
  return {
    id: r.id,
    tenure: r.tenure,
    tenureLabel: TENURE_LABEL[r.tenure],
    documentRef: r.document_ref,
    issuedBy: r.issued_by,
    issuedOn: r.issued_on,
    validUntil: r.valid_until,
    holderName: r.holder_name,
    holderRelation: r.holder_relation,
    holderConsent: r.holder_consent,
    attestedBy: r.attested_by,
    boundaryWitness: r.boundary_witness,
    status: r.status,
    note: r.note,
    capturedBy: r.captured_by,
    capturedByName: r.captured_by ? (names.get(r.captured_by) ?? null) : null,
    capturedAt: r.captured_at,
    checkedByName: r.checked_by ? (names.get(r.checked_by) ?? null) : null,
    checkedAt: r.checked_at,
  };
}

/** Every land record of a field, newest first, with the names of the staff who captured and checked them. */
export async function landHistory(farmId: string) {
  const rows = await all<LandRow>("SELECT * FROM land_records WHERE farm_id = ? ORDER BY captured_at DESC, (status = 'REPLACED')", farmId);
  const ids = [...new Set(rows.flatMap((r) => [r.captured_by, r.checked_by]).filter((x): x is string => !!x))];
  const people = ids.length ? await all<{ id: string; full_name: string }>("SELECT id, full_name FROM profiles WHERE id IN (SELECT jsonb_array_elements_text(?::jsonb)::uuid)", JSON.stringify(ids)) : [];
  const names = new Map(people.map((p) => [p.id, p.full_name]));
  return rows.map((r) => landDto(r, names));
}

export interface LandInput {
  tenure: Tenure;
  documentRef?: string;
  issuedBy: string;
  issuedOn?: string;
  validUntil?: string;
  holderName: string;
  holderRelation?: string;
  holderConsent?: boolean;
  attestedBy: string;
  boundaryWitness: string;
}

/** A field agent records the paper that shows the member may farm this field. An officer checks it next. */
export async function captureLand(farmId: string, b: LandInput, actorId: string) {
  const farm = await one<FarmRow>("SELECT * FROM farms WHERE id = ?", farmId);
  if (!farm) throw notFound("Field");
  const farmer = (await one<FarmerRow>("SELECT * FROM farmers WHERE id = ?", farm.farmer_id))!;
  const name = `${farmer.first_name} ${farmer.last_name}`;
  if (!farmer.collective_id) throw conflict(`Add ${farmer.first_name} to their collective first: the collective confirms who farms each field.`);
  const c = await getCollective(farmer.collective_id);
  const executives = [c.chair_name, c.secretary_name].filter((x): x is string => !!x);
  if (!executives.length) throw conflict(`Record ${c.name}'s chair or secretary first: one of them confirms who farms each field.`);
  if (!executives.some((e) => sameName(e, b.attestedBy))) throw new ApiError(422, `The attestation comes from ${c.name}'s chair or secretary (${executives.join(" or ")}).`);
  if (sameName(b.attestedBy, name)) throw new ApiError(422, "A member can't attest their own field. Ask the collective's other executive.");
  if (NUMBERED.includes(b.tenure) && !b.documentRef?.trim()) throw new ApiError(422, `Enter the number on the ${TENURE_LABEL[b.tenure]}.`);
  const today = businessDate();
  if (b.issuedOn && b.issuedOn > today) throw new ApiError(422, "The document can't be dated in the future.");
  if (b.tenure === "LEASE" && !b.validUntil) throw new ApiError(422, "Enter the date the lease ends.");
  if (b.validUntil && b.validUntil <= today) throw new ApiError(422, "This lease has already ended.");
  if (!sameName(b.holderName, name)) {
    if (!b.holderRelation?.trim()) throw new ApiError(422, `Say who ${b.holderName.trim()} is to ${farmer.first_name}: for example husband, father or landlord.`);
    if (!b.holderConsent) throw new ApiError(422, `${b.holderName.trim()}, whose name is on the document, has to agree in writing to ${farmer.first_name} farming this field with the loan.`);
  }
  const rid = id("land");
  const at = now();
  await tx(async () => {
    await run("UPDATE land_records SET status = 'REPLACED' WHERE farm_id = ? AND status IN ('SUBMITTED','VERIFIED')", farm.id);
    await run(
      `INSERT INTO land_records(id, farm_id, tenure, document_ref, issued_by, issued_on, valid_until, holder_name, holder_relation, holder_consent,
         attested_by, boundary_witness, status, captured_by, captured_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      rid,
      farm.id,
      b.tenure,
      blank(b.documentRef),
      b.issuedBy.trim(),
      b.issuedOn ?? null,
      b.validUntil ?? null,
      b.holderName.trim(),
      blank(b.holderRelation),
      !!b.holderConsent,
      b.attestedBy.trim(),
      b.boundaryWitness.trim(),
      "SUBMITTED",
      actorId,
      at,
    );
    if (!(await one("SELECT 1 FROM alerts WHERE type = 'LAND' AND status = 'OPEN' AND farm_id = ?", farm.id)))
      await run(
        "INSERT INTO alerts(id, loan_id, farm_id, type, severity, title, detail, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
        id("alr"),
        null,
        farm.id,
        "LAND",
        "INFO",
        "Land evidence to check",
        `${name}, ${farm.name}: ${TENURE_LABEL[b.tenure].toLowerCase()} from ${b.issuedBy.trim()}, attested by ${b.attestedBy.trim()}. Check the document and verify it.`,
        "OPEN",
        at,
      );
    await logEvent(
      "farm",
      farm.id,
      "LAND_SUBMITTED",
      `Land evidence captured: ${TENURE_LABEL[b.tenure].toLowerCase()}${b.documentRef?.trim() ? ` ${b.documentRef.trim()}` : ""} from ${b.issuedBy.trim()}, in the name of ${b.holderName.trim()}; attested by ${b.attestedBy.trim()}; boundary walked with ${b.boundaryWitness.trim()}.`,
      actorId,
    );
  });
  return rid;
}

/** An officer checks the captured evidence against the document: verified, or rejected with the reason. */
export async function checkLand(farmId: string, outcome: "VERIFIED" | "REJECTED", note: string | undefined, actorId: string) {
  const r = await liveLand(farmId);
  if (!r) throw conflict("There is no land evidence on this field to check.");
  if (outcome === "VERIFIED" && r.status === "VERIFIED") throw conflict("This land evidence is already verified.");
  if (r.captured_by && r.captured_by === actorId) throw conflict("Someone else must check land evidence you captured.");
  const text = note?.trim() || null;
  if (outcome === "REJECTED" && !text) throw new ApiError(422, "Say what is wrong, so the field agent can put it right.");
  const at = now();
  await tx(async () => {
    await run("UPDATE land_records SET status = ?, note = ?, checked_by = ?, checked_at = ? WHERE id = ?", outcome, text, actorId, at, r.id);
    await run("UPDATE alerts SET status = 'RESOLVED', ack_by = ?, ack_at = ? WHERE type = 'LAND' AND status = 'OPEN' AND farm_id = ?", actorId, at, farmId);
    await logEvent(
      "farm",
      farmId,
      outcome === "VERIFIED" ? "LAND_VERIFIED" : "LAND_REJECTED",
      outcome === "VERIFIED" ? `Land evidence checked and verified (${TENURE_LABEL[r.tenure].toLowerCase()} from ${r.issued_by}).` : `Land evidence rejected: ${text}`,
      actorId,
    );
  });
}
