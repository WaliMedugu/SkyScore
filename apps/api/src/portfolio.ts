// Portfolio figures and the map, computed in the database so they stay fast as the book grows.
import { all, businessDate, json, one } from "./db.ts";
import { getPolicy } from "./policy.ts";

const OPEN = "('ACTIVE','T2_RELEASED','T2_HELD','RESTRUCTURED','DEFAULTED')";

export async function portfolioSummary() {
  const n = async (sql: string) => (await one<{ n: number }>(sql))?.n ?? 0;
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
    one<{ repaid: number; closed: number }>("SELECT COUNT(*) FILTER (WHERE state = 'REPAID')::int repaid, COUNT(*) FILTER (WHERE state IN ('REPAID','DEFAULTED'))::int closed FROM loans"),
    n("SELECT COUNT(*)::int n FROM farmers"),
    n("SELECT COUNT(*)::int n FROM farms"),
    one<{ ha: number }>("SELECT COALESCE(SUM(area_ha),0)::float8 ha FROM farms"),
    n("SELECT COUNT(*)::int n FROM applications"),
    n("SELECT COUNT(*)::int n FROM alerts WHERE status = 'OPEN'"),
    n("SELECT COUNT(*)::int n FROM dealers WHERE active"),
    one<{ n: number; total: number }>("SELECT COUNT(*)::int n, COALESCE(SUM(amount),0)::bigint total FROM payouts WHERE status = 'PENDING'"),
  ]);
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
    alertsOpen,
    dealers,
    settlement: { pending: payouts?.n ?? 0, pendingValue: payouts?.total ?? 0 },
  };
}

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
    ghostFarmsBlocked: s.ghostFarmsBlocked,
    averageScore: s.averageScore,
    photosRead: sat?.photos ?? 0,
    radarPasses: sat?.radar ?? 0,
    photosOnRecord: sat?.found ?? 0,
    fieldsAnalysed: sat?.fields ?? 0,
  };
}
