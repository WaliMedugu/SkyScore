// Public site: what SkyScore is, shown with real fields from space.
import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router";
import { api } from "../lib/api";
import { date, nairaShort } from "../lib/format";
import type { Stats } from "../lib/types";
import { Logo, TopBar, useReveal } from "../components/chrome";
import { Halftone } from "../components/Halftone";

/** Real Sentinel-2 photos of four fields: a dry-season (-1) and a rainy-season (-2) view of each. */
const img = (field: string, n: 1 | 2) => `/img/fields/${field}-${n}.png`;

/** A maize field near Zaria, dry and rainy season, four years running. */
const TIMELAPSE = [
  ["zaria-t1", "2022-01-22"],
  ["zaria-t2", "2022-09-24"],
  ["zaria-t3", "2023-01-17"],
  ["zaria-t4", "2023-09-24"],
  ["zaria-t5", "2024-02-11"],
  ["zaria-t6", "2024-10-23"],
  ["zaria-t7", "2025-02-20"],
  ["zaria-t8", "2025-10-13"],
] as const;

const PLACES = [
  { field: "zaria", place: "Near Zaria, Kaduna" },
  { field: "kachia", place: "Near Kachia, Kaduna" },
  { field: "kuje", place: "Near Kuje, FCT" },
] as const;

const STEPS = [
  {
    n: "01",
    title: "The collective applies",
    text: "No farmer borrows alone. A registered cooperative, farmers' association or aggregator company applies for its members. A field agent walks each member's boundary, and the collective's chair vouches for who farms it.",
    bullets: ["Registered collectives only", "GPS boundary walk, BVN check", "Land paper checked by an officer", "Overlap check on every field"],
  },
  {
    n: "02",
    title: "Read eight seasons",
    text: "Every Sentinel-2 photo of that exact field since 2018, radar that sees through rainy-season cloud, ESA land-cover maps and NASA rainfall, read in about a minute.",
    bullets: ["Sentinel-2 greenness, every 5 days", "Sentinel-1 radar through cloud", "ESA WorldCover cropland check", "NASA POWER rainfall"],
  },
  {
    n: "03",
    title: "Score and explain",
    text: "SkyScore turns the field's farming record into a 0–100 score with six factors and plain reasons. Land that has never been farmed is caught as a ghost farm.",
    bullets: ["Six explainable factors", "Ghost-farm detection", "Officer review for thin records", "Policy the bank controls"],
  },
  {
    n: "04",
    title: "Lend inputs, not cash",
    text: "No cash changes hands. The offer is sized to the field and issued as a voucher for named seed, fertiliser and herbicide at a vetted agro-dealer, whom the bank pays for exactly what was handed over. Tranche two waits until the satellites see the crop come up.",
    bullets: ["No cash to anyone", "Two-tranche voucher", "Dealer paid by the bank", "Crop insurance built in"],
  },
  {
    n: "05",
    title: "Watch the season",
    text: "Every new photo and radar pass updates the loan: green-up verified, stress and flooding flagged, harvest detected and a repayment reminder sent. Farmers check their loan by USSD on any phone.",
    bullets: ["Daily checks from space", "Flood-triggered insurance", "Harvest-timed reminders", "USSD self-service on any phone"],
  },
];

const OBJECTIONS = [
  { k: "Ghost farms", v: "Land with no farming history scores 15 and is declined automatically.", tag: "Fraud" },
  { k: "Clouds", v: "Radar sees through rainy-season cloud; no crop is ever declared missing from clouds alone.", tag: "Coverage" },
  { k: "Lending to individuals", v: "SkyScore doesn't. A registered cooperative, association or aggregator company is the borrower of record, and one member's arrears hold back every member's next loan.", tag: "Policy" },
  {
    k: "Someone else's land",
    v: "Each field carries its land paper, from a Certificate of Occupancy to a village head's allocation or a lease, vouched for by the collective and checked by a loan officer. A boundary that takes in another farmer's field is refused and flagged.",
    tag: "Land",
  },
  { k: "Diverted loans", v: "No cash to spend elsewhere: vouchers for named inputs at vetted dealers, paid by the bank, and tranche two only after the satellites see the crop.", tag: "Use of funds" },
  { k: "Bad weather", v: "Flooding seen from space triggers the crop insurance claim.", tag: "Risk" },
  { k: "Price swings", v: "The harvest is valued at the price when farmers sell to repay, not the year's average, and repayment can never take more than half of it.", tag: "Affordability" },
  { k: "Women farmers", v: "Gender is never part of the score. The bank sees the gender gap, and repayment by gender, on its console.", tag: "Fairness" },
];

const TEAM = [
  { name: "Helen Oyiza Ozipius", role: "Team lead & pitch", image: img("bida", 1) },
  { name: "Wali Medugu", role: "Engineering", image: img("kachia", 2) },
  { name: "Joan Ginikachi Azike", role: "Research", image: img("kuje", 1) },
  { name: "Timothy Ojo Adetunji", role: "Engineering", image: img("zaria", 2) },
];

function Orbit({ seed }: { seed: number }) {
  return (
    <svg viewBox="0 0 200 200" width="100%" height="100%" aria-hidden style={{ maxWidth: 180 }}>
      {[30, 46, 62, 78].map((r, i) => (
        <ellipse key={r} cx="100" cy="100" rx={r} ry={r * (0.32 + ((seed + i) % 3) * 0.12)} transform={`rotate(${seed * 23 + i * 31} 100 100)`} fill="none" stroke="currentColor" strokeWidth="1" opacity={0.75 - i * 0.12} />
      ))}
      <circle cx="100" cy="100" r="5" fill="var(--lime)" />
      <circle cx={100 + 78 * Math.cos(seed)} cy={100 + 30 * Math.sin(seed)} r="3" fill="currentColor" />
    </svg>
  );
}

export function Landing() {
  const nav = useNavigate();
  const root = useReveal<HTMLDivElement>();
  const { data: stats } = useQuery({ queryKey: ["stats"], queryFn: () => api<Stats>("/stats") });

  return (
    <div ref={root}>
      <TopBar
        links={[
          { to: "/explore", label: "Explore" },
          { to: "/#how", label: "How it works" },
          { to: "/#evidence", label: "Evidence" },
          { to: "/#team", label: "Team" },
        ]}
        cta={{ to: "/console", label: "Open console" }}
      />

      {/* Hero */}
      <section className="ruled cols-2" style={{ minHeight: "calc(100vh - 56px)", gridTemplateRows: "1fr 1fr" }}>
        <div className="stack pad-lg fit" style={{ justifyContent: "space-between" }}>
          <div className="stack gap-8">
            <span className="label sq">Credit for young farmers</span>
            <span className="label faint">Underwritten from space · Built for Ecobank</span>
          </div>
          <h1 className="display d-fit">SkyScore</h1>
        </div>
        <div style={{ minHeight: 280 }}>
          <Halftone src={[img("zaria", 1), img("zaria", 2)]} cell={7} interval={3.2} label="A maize field near Zaria, dry season and rainy season" />
        </div>
        <div style={{ minHeight: 280 }}>
          <Halftone src={[img("kachia", 2), img("kachia", 1)]} cell={8} interval={4.1} shape="square" label="A field near Kachia from space" />
        </div>
        <div className="ruled cols-2" style={{ borderBottom: 0 }}>
          <div className="block stack pad-lg">
            <p className="lead">Eight years of satellite photos prove a young farmer's field is real and farmed. SkyScore turns that proof into an input loan in minutes.</p>
            <div className="end" style={{ paddingTop: 24 }}>
              <button className="btn on-block full" onClick={() => nav("/explore")}>
                Try it on any field <span className="arrow">→</span>
              </button>
            </div>
          </div>
          <div className="accent stack pad-lg">
            <p className="lead">No collateral. No paperwork. Evidence.</p>
            <p className="muted" style={{ marginTop: 14 }}>
              Copernicus Sentinel-1 &amp; -2, ESA WorldCover and NASA POWER: free, open and refreshed every five days.
            </p>
            <div className="end label" style={{ paddingTop: 24 }}>
              {stats && stats.photosOnRecord > 0 ? `${stats.photosOnRecord.toLocaleString()} satellite photos on record for ${stats.fieldsAnalysed.toLocaleString()} fields` : " "}
            </div>
          </div>
        </div>
      </section>

      {/* Statement */}
      <section className="ruled cols-2">
        <div className="block stack pad-lg" style={{ minHeight: 420, justifyContent: "flex-end" }}>
          <h2 className="display d-xl upper reveal">
            Proven
            <br />
            from space.
          </h2>
        </div>
        <div className="stack" style={{ minHeight: 420 }}>
          <div className="fogbg pad-lg" style={{ borderBottom: "1px solid var(--rule)" }}>
            <h2 className="display d-xl reveal">Fields</h2>
          </div>
          <div style={{ flex: 1, minHeight: 240 }}>
            <Halftone src={[img("kuje", 1), img("kuje", 2)]} cell={6} interval={3.6} label="A field near Kuje from space" />
          </div>
        </div>
      </section>

      {/* Problem */}
      <section className="ruled cols-2">
        <div className="pad-lg stack gap-16">
          <span className="label sq">The problem</span>
          <p className="faint" style={{ maxWidth: 380 }}>
            Banks can't see a smallholder's field without a costly visit, so they rarely lend. When they do, ghost farms and diverted cash turn agricultural lending into losses.
          </p>
        </div>
        <div className="pad-lg stack gap-24" style={{ maxWidth: 820 }}>
          <p className="d-sm reveal">Nigeria's young farmers can't get credit. They have no land title, no credit history and no collateral: only a field and the will to farm it.</p>
          <p className="d-sm reveal muted">But every field in Nigeria has been photographed from space every five days since 2017. Its farming record already exists. SkyScore reads it.</p>
        </div>
      </section>

      {/* Stats */}
      <section className="ruled cols-4">
        <div className="kpi block">
          <span className="v">
            5<small>days</small>
          </span>
          <span className="label k">Between Sentinel-2 photos of every field in Nigeria</span>
        </div>
        <div className="kpi">
          <span className="v">
            ~60<small>sec</small>
          </span>
          <span className="label k">To read eight seasons of a field's history</span>
        </div>
        <div className="kpi accent">
          <span className="v num">{stats ? stats.photosRead.toLocaleString() : "—"}</span>
          <span className="label k">Satellite photos read by SkyScore so far</span>
        </div>
        <div className="kpi fogbg">
          <span className="v num">{stats?.closedLoans ? `${Math.round(stats.repaymentRate ?? 0)}%` : "—"}</span>
          <span className="label k">
            {stats && stats.loans > 0
              ? `Of ${stats.closedLoans} closed loans repaid${stats.closedLoans ? `, ${Math.round(stats.onTimeRate ?? 0)}% on time` : ""} · ${stats.activeLoans} more in the field · ${nairaShort(stats.disbursed)} in inputs`
              : "Repayment rate"}
          </span>
        </div>
      </section>
      {stats && stats.loans > 0 && (
        <section className="ruled cols-3">
          <div className="kpi">
            <span className="v num">{stats.womenShareOfLoans != null ? `${Math.round(stats.womenShareOfLoans)}%` : "—"}</span>
            <span className="label k">Of loans go to women. Gender is never part of the score</span>
          </div>
          <div className="kpi">
            <span className="v num">{stats.youthShareOfBorrowers != null ? `${Math.round(stats.youthShareOfBorrowers)}%` : "—"}</span>
            <span className="label k">Of borrowers are aged 35 or under</span>
          </div>
          <div className="kpi">
            <span className="v num">{stats.ghostFarmsBlocked}</span>
            <span className="label k">Ghost {stats.ghostFarmsBlocked === 1 ? "farm" : "farms"} refused: land with no farming history</span>
          </div>
        </section>
      )}

      {/* How it works */}
      <section id="how" className="ruled cols-2">
        <div className="fogbg pad-lg stack sticky-col" style={{ justifyContent: "space-between", minHeight: 360 }}>
          <span className="label sq">How it works</span>
          <h2 className="display d-xl upper reveal">
            From
            <br />
            orbit to
            <br />
            inputs
          </h2>
        </div>
        <div className="block">
          {STEPS.map((s, i) => (
            <div key={s.n} className="ruled" style={{ gridTemplateColumns: "1fr 1.4fr", background: "rgba(255,255,255,.12)", borderBottom: i < STEPS.length - 1 ? "1px solid rgba(255,255,255,.12)" : 0 }}>
              <div className="block pad-lg stack gap-16">
                <span className="label muted">{s.n}</span>
                <h3 className="d-sm">{s.title}</h3>
                <div style={{ color: "rgba(255,255,255,.65)", marginTop: 8 }} className="hide-sm">
                  <Orbit seed={i + 1} />
                </div>
              </div>
              <div className="block pad-lg stack gap-24">
                <p className="muted">{s.text}</p>
                <ul className="bullets end">
                  {s.bullets.map((b) => (
                    <li key={b}>{b}</li>
                  ))}
                </ul>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Evidence */}
      <section id="evidence">
        <div className="ruled cols-2">
          <div className="pad-lg stack gap-16">
            <span className="label sq">Evidence</span>
            <h2 className="display d-lg reveal">The same pipeline for every field.</h2>
          </div>
          <div className="pad-lg stack gap-16" style={{ justifyContent: "flex-end" }}>
            <p className="muted" style={{ maxWidth: 520 }}>
              Farms that crop every rainy season score high. Land that has never been farmed, such as a town, woodland or bush, is caught as a ghost farm. The thresholds are calibrated on real fields across Kaduna, Niger and the FCT.
            </p>
            <div>
              <Link to="/explore" className="btn">
                Draw your own field <span className="arrow">→</span>
              </Link>
            </div>
          </div>
        </div>
        <div className="ruled cols-4">
          {PLACES.map((p) => (
            <div key={p.field} className="stack" style={{ background: "var(--bg)" }}>
              <div style={{ aspectRatio: "4/3", position: "relative", background: "var(--bg-2)" }}>
                <Halftone src={[img(p.field, 1), img(p.field, 2)]} cell={5} interval={3.4} label={`${p.place} from space`} />
              </div>
              <div className="pad stack gap-8" style={{ borderTop: "1px solid var(--rule)" }}>
                <span style={{ fontWeight: 500, fontSize: 18, letterSpacing: "-0.02em" }}>{p.place}</span>
                <span className="label faint">Sentinel-2 · dry season and rainy season</span>
              </div>
            </div>
          ))}
          <button onClick={() => nav("/explore")} className="accent stack pad-lg" style={{ border: 0, textAlign: "left", cursor: "pointer", justifyContent: "space-between", minHeight: 280 }}>
            <span className="label sq">Your turn</span>
            <span className="display d-md">Draw any field in Nigeria.</span>
            <span className="row between label">
              Open the explorer <span style={{ fontSize: 20 }}>→</span>
            </span>
          </button>
        </div>
      </section>

      {/* Time-lapse */}
      <section className="ruled cols-2">
        <div className="pad-lg stack gap-16">
          <span className="label sq">Watch a field breathe</span>
          <h2 className="display d-md reveal">Brown every dry season, green every rainy season, year after year.</h2>
          <p className="muted" style={{ maxWidth: 460 }}>
            A maize field near Zaria, photographed by Sentinel-2. That rhythm is the credit history the farmer never had on paper.
          </p>
        </div>
        <div className="ruled cols-4" style={{ borderBottom: 0 }}>
          {TIMELAPSE.map(([file, d]) => (
            <figure key={file} className="stack" style={{ margin: 0 }}>
              <img src={`/img/fields/${file}.png`} alt={`The field on ${date(d)}`} loading="lazy" style={{ width: "100%", aspectRatio: 1, objectFit: "cover", display: "block" }} />
              <figcaption className="label faint pad" style={{ padding: "8px 10px" }}>
                {date(d)}
              </figcaption>
            </figure>
          ))}
        </div>
      </section>

      {/* Objections */}
      <section className="ruled cols-2">
        <div className="fogbg pad-lg stack sticky-col" style={{ justifyContent: "space-between" }}>
          <span className="label sq">Why it holds up</span>
          <h2 className="display d-lg reveal">Built for the hard questions.</h2>
        </div>
        <div>
          {OBJECTIONS.map((o) => (
            <div key={o.k} className="row between gap-24 pad-lg" style={{ borderBottom: "1px solid var(--rule)", alignItems: "flex-start" }}>
              <div className="stack gap-8">
                <h3 className="d-sm">{o.k}</h3>
                <p className="muted" style={{ maxWidth: 520 }}>
                  {o.v}
                </p>
              </div>
              <span className="label faint" style={{ whiteSpace: "nowrap" }}>
                {o.tag}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* Team */}
      <section id="team" className="ruled cols-4">
        {TEAM.map((t, i) => (
          <div key={t.name} className="stack" style={{ minHeight: 360 }}>
            <div style={{ flex: 1, minHeight: 220, position: "relative" }}>
              <Halftone src={t.image} cell={6} shape={i % 2 ? "square" : "circle"} label="Farmland from space" />
            </div>
            <div className="accent row between pad" style={{ alignItems: "flex-end" }}>
              <div className="stack gap-4">
                <span style={{ fontSize: 22, fontWeight: 500, letterSpacing: "-0.03em", lineHeight: 1.05 }}>{t.name}</span>
                <span className="label">{t.role}</span>
              </div>
              <span style={{ fontSize: 20 }}>→</span>
            </div>
          </div>
        ))}
      </section>

      {/* Footer */}
      <footer className="block">
        <div className="ruled cols-2" style={{ background: "rgba(255,255,255,.12)", borderBottom: 0 }}>
          <div className="block pad-lg stack gap-24 fit" style={{ minHeight: 320, justifyContent: "space-between" }}>
            <div className="row gap-12">
              <Logo size={36} />
              <span className="label">Tensor Labs · InnovateX 2026, Abuja</span>
            </div>
            <h2 className="display d-fit">SkyScore</h2>
          </div>
          <div className="block pad-lg stack gap-24">
            <div className="ruled cols-2" style={{ background: "transparent", borderBottom: 0, gap: 24 }}>
              {[
                ["Explore a field", "/explore"],
                ["Loan officer console", "/console"],
                ["Agro-dealer portal", "/dealer"],
                ["API reference", "/docs"],
              ].map(([label, to]) => (
                <a key={to} href={to} className="row between label" style={{ background: "transparent", borderBottom: "1px solid rgba(255,255,255,.2)", paddingBottom: 10 }}>
                  {label} <span>→</span>
                </a>
              ))}
            </div>
            <p className="muted end" style={{ fontSize: 13, maxWidth: 560 }}>
              Contains modified Copernicus Sentinel data (2018–2026), processed via the Microsoft Planetary Computer; ESA WorldCover 2021; Impact Observatory land cover; NASA POWER rainfall.
            </p>
          </div>
        </div>
      </footer>
    </div>
  );
}
