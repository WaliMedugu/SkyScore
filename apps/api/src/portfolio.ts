// Portfolio figures and the map, computed in the database so they stay fast as the book grows.
import { nextSeasonYear } from "./analysis.ts";
import { all, businessDate, json, one } from "./db.ts";
import { getPolicy } from "./policy.ts";
import { inList } from "./views.ts";

const OPEN = "('ACTIVE','T2_RELEASED','T2_HELD','RESTRUCTURED','DEFAULTED')";

export async function portfolioSummary() {
  const n = async (sql: string) => (await one<{ n: number }>(sql))?.n ?? 0;
  // Started together with the figures below, so the summary costs as few round trips as possible.
  const lensP = bookLens();
  const groupsP = Promise.all([
    one<{ total: number; verified: number; pending: number; suspended: number; in_arrears: number }>(`
      SELECT COUNT(*)::int total,
        COUNT(*) FILTER (WHERE status = 'VERIFIED')::int verified,
        COUNT(*) FILTER (WHERE status = 'PENDING')::int pending,
        COUNT(*) FILTER (WHERE status = 'SUSPENDED')::int suspended,
        COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM loans l WHERE l.collective_id = c.id AND l.state = 'DEFAULTED'))::int in_arrears
      FROM collectives c`),
    n("SELECT COUNT(*)::int n FROM farmers WHERE collective_id IS NULL"),
    n("SELECT COUNT(*)::int n FROM land_records WHERE status = 'SUBMITTED'"),
  ]);
  const [byStatusRows, byStateRows, healthRows, ledger, ghost, avg, approved, closed, farmers, farms, hectares, appsTotal, alertsOpen, dealers, payouts] = await Promise.all([
    all<{ status: string; n: number }>("SELECT status, COUNT(*)::int n FROM applications GROUP BY status"),
    all<{ state: string; n: number }>("SELECT state, COUNT(*)::int n FROM loans GROUP BY state"),
    all<{ health: string; n: number }>(`SELECT health, COUNT(*)::int n FROM loans WHERE state IN ${OPEN} GROUP BY health`),
    // Per-loan balances from the double-entry journal.
    all<{ account: string; outstanding: number; disbursed: number; repaid: number; insurance: number }>(`
      SELECT p->>'account' AS account,
        SUM((p->>'debit')::numeric - (p->>'credit')::numeric)::float8 AS outstanding,
        SUM(CASE WHEN j.kind = 'VOUCHER_REDEEMED' THEN (p->>'debit')::numeric ELSE 0 END)::float8 AS disbursed,
        SUM(CASE WHEN j.kind = 'REPAYMENT' THEN (p->>'credit')::numeric ELSE 0 END)::float8 AS repaid,
        SUM(CASE WHEN j.kind = 'INSURANCE_CLAIM' THEN (p->>'credit')::numeric ELSE 0 END)::float8 AS insurance
      FROM journal j CROSS JOIN LATERAL jsonb_array_elements(j.postings) p
      WHERE p->>'account' LIKE 'loan:%'
      GROUP BY p->>'account'`),
    one<{ n: number; ha: number }>("SELECT COUNT(*)::int n, COALESCE(SUM(f.area_ha),0)::float8 ha FROM applications a JOIN farms f ON f.id = a.farm_id WHERE a.ghost"),
    one<{ s: number | null }>("SELECT AVG(score)::float8 s FROM applications WHERE score IS NOT NULL"),
    one<{ total: number; n: number }>("SELECT COALESCE(SUM(principal),0)::bigint total, COUNT(*)::int n FROM loans"),
    // A loan is repaid on time when its last payment came in by the due date (which already includes the grace period).
    one<{ repaid: number; closed: number; on_time: number }>(`
      SELECT COUNT(*) FILTER (WHERE l.state = 'REPAID')::int repaid,
        COUNT(*) FILTER (WHERE l.state IN ('REPAID','DEFAULTED'))::int closed,
        COUNT(*) FILTER (WHERE l.state = 'REPAID' AND (r.last_paid AT TIME ZONE 'Africa/Lagos')::date <= l.due_date)::int on_time
      FROM loans l LEFT JOIN LATERAL (SELECT MAX(created_at) last_paid FROM repayments WHERE loan_id = l.id) r ON true`),
    n("SELECT COUNT(*)::int n FROM farmers"),
    n("SELECT COUNT(*)::int n FROM farms"),
    one<{ ha: number }>("SELECT COALESCE(SUM(area_ha),0)::float8 ha FROM farms"),
    n("SELECT COUNT(*)::int n FROM applications"),
    n("SELECT COUNT(*)::int n FROM alerts WHERE status = 'OPEN'"),
    n("SELECT COUNT(*)::int n FROM dealers WHERE active"),
    one<{ n: number; total: number }>("SELECT COUNT(*)::int n, COALESCE(SUM(amount),0)::bigint total FROM payouts WHERE status = 'PENDING'"),
  ]);
  const [groups, unattached, landWaiting] = await groupsP;
  const health = Object.fromEntries(healthRows.map((r) => [r.health, r.n]));
  const sum = (k: "disbursed" | "repaid" | "insurance") => Math.round(ledger.reduce((s, r) => s + r[k], 0));
  return {
    businessDate: businessDate(),
    farmers,
    farms,
    hectares: Math.round((hectares?.ha ?? 0) * 10) / 10,
    applications: { total: appsTotal, byStatus: Object.fromEntries(byStatusRows.map((r) => [r.status, r.n])) },
    ghostFarmsBlocked: ghost?.n ?? 0,
    ghostHectaresBlocked: Math.round((ghost?.ha ?? 0) * 10) / 10,
    averageScore: avg?.s == null ? null : Math.round(avg.s),
    loans: { total: approved?.n ?? 0, byState: Object.fromEntries(byStateRows.map((r) => [r.state, r.n])), active: Object.values(health).reduce((a, b) => a + b, 0) },
    health,
    money: {
      approved: approved?.total ?? 0,
      disbursed: sum("disbursed"),
      outstanding: Math.round(ledger.reduce((s, r) => s + Math.max(0, r.outstanding), 0)),
      repaid: sum("repaid"),
      insurancePaid: sum("insurance"),
    },
    repaymentRate: closed?.closed ? Math.round(((closed.repaid ?? 0) / closed.closed) * 1000) / 10 : null,
    onTimeRate: closed?.closed ? Math.round(((closed.on_time ?? 0) / closed.closed) * 1000) / 10 : null,
    closedLoans: closed?.closed ?? 0,
    lens: await lensP,
    // Farmers borrow through collectives; these say how much of the book is ready to.
    collectives: {
      total: groups?.total ?? 0,
      verified: groups?.verified ?? 0,
      pending: groups?.pending ?? 0,
      suspended: groups?.suspended ?? 0,
      inArrears: groups?.in_arrears ?? 0,
      farmersWithout: unattached,
    },
    landWaiting,
    alertsOpen,
    dealers,
    settlement: { pending: payouts?.n ?? 0, pendingValue: payouts?.total ?? 0 },
  };
}

const pct = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : null);
/** Youth, as InnovateX and Nigeria's youth policy define it: up to 35 years old. */
export const YOUTH_MAX_AGE = 35;

/**
 * Who the book lends to and how each group fares. The score never uses gender or age; these figures exist to
 * measure the gender gap (smaller loans for women, usually because their fields are smaller) and youth reach.
 */
export async function bookLens() {
  const youthFrom = Number(businessDate().slice(0, 4)) - YOUTH_MAX_AGE;
  const [farmers, apps, loans, youth] = await Promise.all([
    all<{ g: string; n: number }>("SELECT COALESCE(gender, 'unknown') g, COUNT(*)::int n FROM farmers GROUP BY 1"),
    all<{ g: string; total: number; approved: number; decided: number }>(`
      SELECT COALESCE(f.gender, 'unknown') g, COUNT(*)::int total,
        COUNT(*) FILTER (WHERE a.status IN ('APPROVED','ACCEPTED'))::int approved,
        COUNT(*) FILTER (WHERE a.status IN ('APPROVED','ACCEPTED','DECLINED'))::int decided
      FROM applications a JOIN farmers f ON f.id = a.farmer_id GROUP BY 1`),
    all<{ g: string; loans: number; principal: number; ha: number; closed: number; repaid: number; on_time: number }>(`
      SELECT COALESCE(f.gender, 'unknown') g, COUNT(*)::int loans, COALESCE(SUM(l.principal),0)::bigint principal,
        COALESCE(SUM(fm.area_ha),0)::float8 ha,
        COUNT(*) FILTER (WHERE l.state IN ('REPAID','DEFAULTED'))::int closed,
        COUNT(*) FILTER (WHERE l.state = 'REPAID')::int repaid,
        COUNT(*) FILTER (WHERE l.state = 'REPAID' AND (r.last_paid AT TIME ZONE 'Africa/Lagos')::date <= l.due_date)::int on_time
      FROM loans l JOIN farmers f ON f.id = l.farmer_id JOIN farms fm ON fm.id = l.farm_id
      LEFT JOIN LATERAL (SELECT MAX(created_at) last_paid FROM repayments WHERE loan_id = l.id) r ON true
      GROUP BY 1`),
    one<{ farmers: number; young: number; borrowers: number; young_borrowers: number }>(
      `SELECT COUNT(*)::int farmers, COUNT(*) FILTER (WHERE birth_year >= ?)::int young,
         COUNT(*) FILTER (WHERE EXISTS (SELECT 1 FROM loans l WHERE l.farmer_id = farmers.id))::int borrowers,
         COUNT(*) FILTER (WHERE birth_year >= ? AND EXISTS (SELECT 1 FROM loans l WHERE l.farmer_id = farmers.id))::int young_borrowers
       FROM farmers`,
      youthFrom,
      youthFrom,
    ),
  ]);
  const groups = ["female", "male", "unknown"]
    .map((g) => {
      const f = farmers.find((x) => x.g === g)?.n ?? 0;
      const a = apps.find((x) => x.g === g);
      const l = loans.find((x) => x.g === g);
      return {
        gender: g,
        farmers: f,
        applications: a?.total ?? 0,
        approvalRate: pct(a?.approved ?? 0, a?.decided ?? 0),
        loans: l?.loans ?? 0,
        principal: l?.principal ?? 0,
        averageLoan: l?.loans ? Math.round(l.principal / l.loans) : null,
        perHectare: l?.ha ? Math.round(l.principal / l.ha) : null,
        averageHa: l?.loans ? Math.round((l.ha / l.loans) * 100) / 100 : null,
        repaymentRate: pct(l?.repaid ?? 0, l?.closed ?? 0),
        onTimeRate: pct(l?.on_time ?? 0, l?.closed ?? 0),
        closedLoans: l?.closed ?? 0,
      };
    })
    .filter((g) => g.gender !== "unknown" || g.farmers > 0);
  const total = (k: "farmers" | "loans" | "principal") => groups.reduce((s, g) => s + g[k], 0);
  const women = groups.find((g) => g.gender === "female");
  return {
    gender: groups,
    women: {
      shareOfFarmers: pct(women?.farmers ?? 0, total("farmers")),
      shareOfLoans: pct(women?.loans ?? 0, total("loans")),
      shareOfPrincipal: pct(women?.principal ?? 0, total("principal")),
    },
    youth: {
      maxAge: YOUTH_MAX_AGE,
      shareOfFarmers: pct(youth?.young ?? 0, youth?.farmers ?? 0),
      shareOfBorrowers: pct(youth?.young_borrowers ?? 0, youth?.borrowers ?? 0),
    },
  };
}

/**
 * Farmers whose last loan has closed: the start of next season's book. A loan repaid on time raises the
 * next limit one step up the graduation ladder; a defaulted one has to be repaid first.
 */
export async function returningFarmers() {
  const policy = getPolicy();
  const caps = policy.lending.caps;
  const rows = await all<{
    farmer_id: string;
    first_name: string;
    last_name: string;
    gender: string | null;
    hub: string | null;
    prior_on_time: number;
    collective_id: string | null;
    collective_name: string | null;
    collective_status: string | null;
    land_status: string | null;
    loan_id: string;
    state: string;
    crop: string;
    principal: number;
    due_date: string;
    season_year: number;
    farm_id: string;
    farm_name: string;
    area_ha: number;
    farm_crop: string;
    planting_month: number | null;
    last_paid: string | null;
  }>(`
    SELECT f.id farmer_id, f.first_name, f.last_name, f.gender, f.hub, f.prior_on_time,
      f.collective_id, c.name collective_name, c.status collective_status, lr.status land_status,
      l.id loan_id, l.state, l.crop, l.principal, l.due_date, l.season_year,
      fm.id farm_id, fm.name farm_name, fm.area_ha, fm.crop farm_crop, fm.planting_month, r.last_paid
    FROM farmers f
    JOIN LATERAL (SELECT * FROM loans WHERE farmer_id = f.id ORDER BY created_at DESC LIMIT 1) l ON true
    JOIN farms fm ON fm.id = l.farm_id
    LEFT JOIN collectives c ON c.id = f.collective_id
    LEFT JOIN LATERAL (SELECT status FROM land_records WHERE farm_id = fm.id AND status IN ('SUBMITTED','VERIFIED') LIMIT 1) lr ON true
    LEFT JOIN LATERAL (SELECT MAX(created_at) last_paid FROM repayments WHERE loan_id = l.id) r ON true
    WHERE l.state IN ('REPAID','DEFAULTED')
    ORDER BY r.last_paid DESC NULLS LAST`);
  const today = businessDate();
  const next = rows.map((r) => {
    const crop = policy.crops[r.farm_crop as keyof typeof policy.crops];
    return nextSeasonYear(today, r.planting_month ?? crop?.plantMonth ?? 6);
  });
  const applied = rows.length
    ? await all<{ farmer_id: string; season_year: number; id: string; status: string }>(
        `SELECT DISTINCT ON (farmer_id, season_year) farmer_id, season_year, id, status FROM applications
         WHERE ${inList("farmer_id")} AND status <> 'DECLINED' ORDER BY farmer_id, season_year, created_at DESC`,
        JSON.stringify(rows.map((r) => r.farmer_id)),
      )
    : [];
  return rows.map((r, i) => {
    const app = applied.find((a) => a.farmer_id === r.farmer_id && a.season_year === next[i]);
    const onTime = r.state === "REPAID" && !!r.last_paid && localDate(r.last_paid) <= r.due_date;
    return {
      farmerId: r.farmer_id,
      name: `${r.first_name} ${r.last_name}`,
      gender: r.gender,
      hub: r.hub,
      farmId: r.farm_id,
      farmName: r.farm_name,
      areaHa: r.area_ha,
      lastLoan: { id: r.loan_id, state: r.state, crop: r.crop, principal: r.principal, seasonYear: r.season_year, dueDate: r.due_date, repaidOn: r.last_paid ? localDate(r.last_paid) : null, onTime },
      repaidOnTimeLoans: r.prior_on_time,
      nextSeason: next[i],
      nextLimit: caps[Math.min(r.prior_on_time, caps.length - 1)],
      status: r.state === "DEFAULTED" ? "OWES" : app ? "APPLIED" : "READY",
      nextApplication: app ? { id: app.id, status: app.status } : null,
      collective: r.collective_id ? { id: r.collective_id, name: r.collective_name, status: r.collective_status } : null,
      // What has to be in place before next season's loan can open.
      needs: [
        !r.collective_id && "collective",
        r.collective_id && r.collective_status !== "VERIFIED" && "verification",
        r.land_status !== "VERIFIED" && "land",
      ].filter((x): x is "collective" | "verification" | "land" => !!x),
    };
  });
}

/** The calendar day in Nigeria of a timestamp. */
const localDate = (iso: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(iso));

export async function portfolioMap() {
  const policy = getPolicy();
  const rows = await all<{
    id: string;
    name: string;
    polygon: unknown;
    area_ha: number;
    crop: string;
    lng: number;
    lat: number;
    place: string | null;
    farmer: string | null;
    app_status: string | null;
    score: number | null;
    band: string | null;
    ghost: boolean | null;
    loan_id: string | null;
    loan_state: string | null;
    health: string | null;
  }>(`
    SELECT f.id, f.name, f.polygon, f.area_ha, f.crop, f.lng, f.lat, f.place,
      (fr.first_name || ' ' || fr.last_name) AS farmer,
      a.status AS app_status, a.score, a.band, a.ghost,
      l.id AS loan_id, l.state AS loan_state, l.health
    FROM farms f
    LEFT JOIN farmers fr ON fr.id = f.farmer_id
    LEFT JOIN LATERAL (SELECT * FROM applications WHERE farm_id = f.id ORDER BY created_at DESC LIMIT 1) a ON true
    LEFT JOIN LATERAL (SELECT * FROM loans WHERE farm_id = f.id ORDER BY created_at DESC LIMIT 1) l ON true
  `);
  return {
    type: "FeatureCollection" as const,
    features: rows.map((r) => ({
      type: "Feature" as const,
      geometry: json(r.polygon),
      properties: {
        farmId: r.id,
        name: r.name,
        farmer: r.farmer,
        crop: r.crop,
        cropLabel: policy.crops[r.crop as keyof typeof policy.crops]?.label ?? r.crop,
        areaHa: r.area_ha,
        lng: r.lng,
        lat: r.lat,
        place: r.place,
        applicationStatus: r.app_status,
        score: r.score,
        band: r.band,
        ghost: !!r.ghost,
        loanId: r.loan_id,
        loanState: r.loan_state,
        health: r.health,
        // One colour key for the map: ghost > loan health > application status.
        status: r.ghost ? "GHOST" : r.loan_state === "REPAID" ? "REPAID" : (r.health ?? r.app_status ?? "MAPPED"),
      },
    })),
  };
}

/** Aggregate, non-personal figures for the public site. */
export async function publicStats() {
  const s = await portfolioSummary();
  const sat = await one<{ photos: number; radar: number; found: number; fields: number }>(`
    SELECT COALESCE(SUM(jsonb_array_length(bundle->'optical')),0)::int photos,
      COALESCE(SUM(jsonb_array_length(bundle->'radar')),0)::int radar,
      COALESCE(SUM((bundle->>'scenesFound')::int),0)::int found,
      COUNT(DISTINCT polygon_key)::int fields
    FROM analyses WHERE status = 'done'`);
  return {
    farmers: s.farmers,
    hectares: s.hectares,
    loans: s.loans.total,
    disbursed: s.money.disbursed,
    repaymentRate: s.repaymentRate,
    onTimeRate: s.onTimeRate,
    closedLoans: s.closedLoans,
    activeLoans: s.loans.active,
    womenShareOfLoans: s.lens.women.shareOfLoans,
    youthShareOfBorrowers: s.lens.youth.shareOfBorrowers,
    ghostFarmsBlocked: s.ghostFarmsBlocked,
    averageScore: s.averageScore,
    photosRead: sat?.photos ?? 0,
    radarPasses: sat?.radar ?? 0,
    photosOnRecord: sat?.found ?? 0,
    fieldsAnalysed: sat?.fields ?? 0,
  };
}
