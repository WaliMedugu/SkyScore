// The officer's command view: the loan book from space, open alerts, settlement and activity.
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { api } from "../../lib/api";
import { ago, ha, naira, nairaShort, STATUS_FILL, words } from "../../lib/format";
import type { Alert, BookLens, Dealer, EventRow, GenderGroup, MapFeature, ReturningFarmer, Summary } from "../../lib/types";
import { Pill } from "../../components/chrome";
import { MapView, type MapShape } from "../../components/MapView";
import { PageHead, useSummary } from "./Layout";

const LEGEND = ["HEALTHY", "WATCH", "STRESS", "FLOOD", "NO_DATA", "REPAID", "REVIEW", "APPROVED", "GHOST", "DECLINED"];

const rate = (v: number | null | undefined) => (v == null ? "—" : `${Math.round(v)}%`);

/**
 * Women and men side by side. Gender is never a score input; this is how the bank sees whether women get
 * smaller loans, and why (per hectare the terms are the same, so a gap means smaller fields).
 */
function WhoWeLendTo({ lens }: { lens: BookLens }) {
  const women = lens.gender.find((g) => g.gender === "female");
  const men = lens.gender.find((g) => g.gender === "male");
  const rows: [string, (g: GenderGroup) => string][] = [
    ["Farmers", (g) => String(g.farmers)],
    ["Approval rate", (g) => rate(g.approvalRate)],
    ["Loans", (g) => String(g.loans)],
    ["Average loan", (g) => (g.averageLoan == null ? "—" : naira(g.averageLoan))],
    ["Average field", (g) => (g.averageHa == null ? "—" : ha(g.averageHa))],
    ["Loan per hectare", (g) => (g.perHectare == null ? "—" : naira(g.perHectare))],
    ["Closed loans repaid", (g) => (g.closedLoans ? `${rate(g.repaymentRate)} of ${g.closedLoans}` : "none closed yet")],
    ["Repaid on time", (g) => (g.closedLoans ? rate(g.onTimeRate) : "—")],
  ];
  let gap = "";
  if (women?.averageLoan && men?.averageLoan && women.perHectare && men.perHectare) {
    const size = Math.round((1 - women.averageLoan / men.averageLoan) * 100);
    const perHa = Math.round((1 - women.perHectare / men.perHectare) * 100);
    gap =
      size > 0
        ? `Women's loans are ${size}% smaller than men's on average${Math.abs(perHa) <= 5 ? `, but per hectare they're within ${Math.max(1, Math.abs(perHa))}%: the gap comes from smaller fields, not from the score.` : `, and ${perHa > 0 ? `${perHa}% smaller` : `${-perHa}% larger`} per hectare.`}`
        : `Women's loans are as large as men's or larger (${-size}% on average).`;
  }
  return (
    <section className="ruled" style={{ gridTemplateColumns: "minmax(0,1.4fr) minmax(0,1fr)" }}>
      <div className="pad-lg stack gap-12">
        <span className="label sq">Who we lend to</span>
        <table className="table">
          <thead>
            <tr>
              <th />
              <th className="num">Women</th>
              <th className="num">Men</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, fmt]) => (
              <tr key={label}>
                <td>{label}</td>
                <td className="num mono">{women ? fmt(women) : "—"}</td>
                <td className="num mono">{men ? fmt(men) : "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="pad-lg stack gap-12" style={{ background: "var(--fog)" }}>
        <span className="label sq">The gender gap</span>
        <span className="v num" style={{ fontSize: 56, lineHeight: 1 }}>
          {rate(lens.women.shareOfLoans)}
        </span>
        <span className="label k">of loans go to women ({rate(lens.women.shareOfFarmers)} of farmers registered)</span>
        {gap && <p style={{ fontSize: 15 }}>{gap}</p>}
        <p className="muted" style={{ fontSize: 13 }}>
          Gender and age are never inputs to the score. {rate(lens.youth.shareOfBorrowers)} of borrowers are aged {lens.youth.maxAge} or under.
        </p>
      </div>
    </section>
  );
}

const NEED: Record<string, string> = { collective: "join a collective", verification: "collective to be verified", land: "land evidence to check" };

/** Farmers borrow through collectives: how much of the book is set up to. */
function GroupLending({ s }: { s: Summary }) {
  const c = s.collectives;
  return (
    <section className="ruled cols-4">
      <Link to="/console/collectives" className="kpi block">
        <span className="v num">
          {c.verified}
          <small>/ {c.total}</small>
        </span>
        <span className="label k">Collectives verified: farmers borrow through them, never alone →</span>
      </Link>
      <div className="kpi">
        <span className="v num" style={c.inArrears ? { color: "var(--stress)" } : undefined}>
          {c.inArrears}
        </span>
        <span className="label k">{c.inArrears ? "Collectives with a member in arrears: their next loans wait" : "Collectives with a member in arrears"}</span>
      </div>
      <div className="kpi accent">
        <span className="v num">{s.landWaiting}</span>
        <span className="label k">Land evidence waiting for an officer's check</span>
      </div>
      <Link to="/console/farmers" className="kpi fogbg">
        <span className="v num">{c.farmersWithout}</span>
        <span className="label k">Farmers not yet in a collective: they can't apply until they join one →</span>
      </Link>
    </section>
  );
}

/** Farmers whose last loan has closed: next season's book, with the limit each has earned. */
function ReturningFarmers() {
  const { data: rows = [] } = useQuery({ queryKey: ["returning"], queryFn: () => api<ReturningFarmer[]>("/portfolio/returning") });
  if (!rows.length) return null;
  const ready = rows.filter((r) => r.status === "READY");
  return (
    <section className="ruled">
      <div className="stack">
        <div className="row between pad" style={{ borderBottom: "1px solid var(--rule)" }}>
          <span className="label sq">Ready for next season · {ready.length} of {rows.length} returning farmers</span>
          <span className="label faint">A loan repaid on time raises the next limit</span>
        </div>
        {rows.slice(0, 8).map((r) => (
          <Link key={r.farmerId} to={`/console/farmers/${r.farmerId}`} className="row between pad wrap gap-8" style={{ borderBottom: "1px solid var(--rule)" }}>
            <span className="stack gap-4">
              <span style={{ fontWeight: 500 }}>{r.name}</span>
              <span className="muted" style={{ fontSize: 13 }}>
                {r.lastLoan.seasonYear} {words(r.lastLoan.crop).toLowerCase()} loan {r.lastLoan.state === "REPAID" ? (r.lastLoan.onTime ? "repaid on time" : "repaid late") : "overdue"}
                {r.lastLoan.repaidOn ? ` · ${r.lastLoan.repaidOn}` : ""} · {ha(r.areaHa)} · {r.collective?.name ?? "no collective"}
              </span>
              {r.status !== "OWES" && r.needs.length > 0 && (
                <span className="label" style={{ color: "var(--stress)" }}>
                  Before the next loan: {r.needs.map((n) => NEED[n]).join(" · ")}
                </span>
              )}
            </span>
            <span className="row gap-8">
              <span className="mono num">{r.status === "OWES" ? "—" : `${r.nextSeason}: up to ${nairaShort(r.nextLimit)}`}</span>
              <Pill status={r.status === "READY" ? "APPROVED" : r.status === "APPLIED" ? "REVIEW" : "DEFAULTED"} label={r.status === "READY" ? "Ready to apply" : r.status === "APPLIED" ? "Applied" : "Owes"} />
            </span>
          </Link>
        ))}
      </div>
    </section>
  );
}

export function Overview() {
  const nav = useNavigate();
  const { data: s } = useSummary();
  const { data: map } = useQuery({ queryKey: ["map"], queryFn: () => api<{ features: MapFeature[] }>("/portfolio/map"), refetchInterval: 20_000 });
  const { data: dealers = [] } = useQuery({ queryKey: ["dealers"], queryFn: () => api<Dealer[]>("/dealers") });
  const { data: alerts = [] } = useQuery({ queryKey: ["alerts", "OPEN"], queryFn: () => api<Alert[]>("/alerts?status=OPEN"), refetchInterval: 20_000 });
  const { data: events = [] } = useQuery({ queryKey: ["events", "recent"], queryFn: () => api<EventRow[]>("/events?limit=14"), refetchInterval: 20_000 });
  const [sel, setSel] = useState<string | null>(null);

  const features = map?.features ?? [];
  const shapes: MapShape[] = features.map((f) => ({
    id: f.properties.farmId,
    polygon: f.geometry,
    status: f.properties.status,
    tooltip: `${f.properties.farmer ?? "—"} · ${f.properties.cropLabel} · ${f.properties.status.replace(/_/g, " ").toLowerCase()}`,
  }));
  const selected = features.find((f) => f.properties.farmId === sel)?.properties;
  const counts = features.reduce<Record<string, number>>((a, f) => ((a[f.properties.status] = (a[f.properties.status] ?? 0) + 1), a), {});

  return (
    <div>
      <PageHead label="Portfolio" title="The loan book, from space.">
        {s && s.settlement.pending > 0 && (
          <Link className="btn small lime" to="/console/settlement">
            {s.settlement.pending} payments to settle · {nairaShort(s.settlement.pendingValue)} <span className="arrow">→</span>
          </Link>
        )}
      </PageHead>

      <section className="ruled cols-4">
        <div className="kpi block">
          <span className="v num">{s?.loans.active ?? "—"}</span>
          <span className="label k">
            Active loans · {s?.health.HEALTHY ?? 0} healthy · {(s?.health.STRESS ?? 0) + (s?.health.FLOOD ?? 0)} need attention
          </span>
        </div>
        <div className="kpi">
          <span className="v num">{nairaShort(s?.money.disbursed)}</span>
          <span className="label k">
            Inputs disbursed · {nairaShort(s?.money.outstanding)} outstanding · {nairaShort(s?.money.repaid)} repaid
          </span>
        </div>
        <div className="kpi accent">
          <span className="v num">{s?.repaymentRate != null ? `${Math.round(s.repaymentRate)}%` : "—"}</span>
          <span className="label k">
            {s?.closedLoans
              ? `Of ${s.closedLoans} closed loans repaid · ${Math.round(s.onTimeRate ?? 0)}% on time`
              : "Repayment rate: no loan has closed yet"}
          </span>
        </div>
        <div className="kpi fogbg">
          <span className="v num">{s?.ghostFarmsBlocked ?? "—"}</span>
          <span className="label k">Ghost farms blocked · {ha(s?.ghostHectaresBlocked)} of non-farmland refused</span>
        </div>
      </section>

      <section className="ruled" style={{ gridTemplateColumns: "minmax(0, 1.7fr) minmax(300px, 1fr)" }}>
        <div style={{ position: "relative", height: "min(64vh, 620px)", minHeight: 380 }}>
          <MapView shapes={shapes} selected={sel} onSelect={setSel} points={dealers.filter((d) => d.lat && d.lng).map((d) => ({ id: d.id, lat: d.lat!, lng: d.lng!, label: `${d.name} (agro-dealer)` }))} />
        </div>
        <div className="stack">
          {selected ? (
            <div className="pad-lg stack gap-12" style={{ borderBottom: "1px solid var(--rule)" }}>
              <div className="row between">
                <span className="label sq">{selected.place}</span>
                <button className="btn ghost small" onClick={() => setSel(null)}>
                  Close
                </button>
              </div>
              <h2 className="d-sm">{selected.farmer}</h2>
              <p className="muted">
                {selected.cropLabel} · {ha(selected.areaHa)} · SkyScore {selected.score ?? "—"} {selected.band ? `(band ${selected.band})` : ""}
              </p>
              <div className="row gap-8 wrap">
                <Pill status={selected.status} />
                {selected.loanState && <Pill status={selected.loanState} />}
              </div>
              <div className="row gap-8 wrap" style={{ marginTop: 8 }}>
                {selected.loanId && (
                  <button className="btn small" onClick={() => nav(`/console/loans/${selected.loanId}`)}>
                    Open loan <span className="arrow">→</span>
                  </button>
                )}
                <button className="btn ghost small" onClick={() => nav(`/console/farmers?q=${encodeURIComponent(selected.farmer ?? "")}`)}>
                  Farmer
                </button>
              </div>
            </div>
          ) : (
            <div className="pad-lg stack gap-12" style={{ borderBottom: "1px solid var(--rule)" }}>
              <span className="label sq">Map key</span>
              {LEGEND.filter((k) => counts[k]).map((k) => (
                <div key={k} className="row between">
                  <span className="row gap-8">
                    <i style={{ width: 12, height: 12, background: STATUS_FILL[k], border: "1px solid var(--navy)", display: "inline-block" }} />
                    {words(k)}
                  </span>
                  <span className="mono num">{counts[k]}</span>
                </div>
              ))}
              <p className="faint" style={{ fontSize: 12 }}>
                {s ? `${s.farms} farms · ${s.hectares} ha · ${s.dealers} agro-dealers (blue dots)` : ""}. Click a field for details.
              </p>
            </div>
          )}
          <div className="stack" style={{ overflowY: "auto", flex: 1 }}>
            <div className="row between pad" style={{ borderBottom: "1px solid var(--rule)" }}>
              <span className="label sq">Open alerts</span>
              <Link to="/console/alerts" className="label">
                All →
              </Link>
            </div>
            {alerts.slice(0, 6).map((a) => (
              <button key={a.id} onClick={() => a.loanId && nav(`/console/loans/${a.loanId}`)} className="stack gap-4 pad" style={{ border: 0, borderBottom: "1px solid var(--rule)", background: "var(--bg)", textAlign: "left", cursor: "pointer" }}>
                <span className="row between gap-8">
                  <span style={{ fontWeight: 500 }}>{a.title}</span>
                  <Pill status={a.type} />
                </span>
                <span className="muted" style={{ fontSize: 13 }}>
                  {a.farmerName} · {a.farmName}
                </span>
              </button>
            ))}
            {!alerts.length && <p className="pad muted">No open alerts. Every active crop looks fine from space.</p>}
          </div>
        </div>
      </section>

      {s && <GroupLending s={s} />}
      {s && <WhoWeLendTo lens={s.lens} />}
      <ReturningFarmers />

      <section className="ruled cols-2">
        <div className="pad-lg stack gap-12">
          <span className="label sq">Book by status</span>
          {s &&
            Object.entries(s.applications.byStatus).map(([k, v]) => (
              <div key={k} className="row between" style={{ borderBottom: "1px solid var(--rule)", paddingBottom: 8 }}>
                <Pill status={k} />
                <span className="mono num">{v} applications</span>
              </div>
            ))}
          {s && (
            <p className="muted" style={{ fontSize: 13 }}>
              Average SkyScore {s.averageScore ?? "—"} · approved {naira(s.money.approved)} · insurance paid {naira(s.money.insurancePaid)}
            </p>
          )}
        </div>
        <div className="stack">
          <div className="row between pad" style={{ borderBottom: "1px solid var(--rule)" }}>
            <span className="label sq">Activity</span>
            <Link to="/console/activity" className="label">
              All →
            </Link>
          </div>
          {events.map((e) => (
            <div key={e.id} className="row gap-12 pad" style={{ borderBottom: "1px solid var(--rule)", alignItems: "flex-start" }}>
              <span className="label faint" style={{ width: 90, flex: "none" }}>
                {ago(e.createdAt)}
              </span>
              <span style={{ fontSize: 14 }}>{e.message}</span>
            </div>
          ))}
          {!events.length && <p className="pad muted">Nothing yet.</p>}
        </div>
      </section>
    </div>
  );
}
