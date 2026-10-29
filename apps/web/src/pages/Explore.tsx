// Public field explorer: draw any field and watch eight years of satellite evidence stream in. The land check mode
// (/explore?mode=land) reads the same evidence for land-backed lending: land use each year, building, floods, claims.
import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link, useSearchParams } from "react-router";
import { polygonFrom, type LandReport, type Polygon } from "@skyscore/engine";
import { api } from "../lib/api";
import { ha, naira, pct, words } from "../lib/format";
import { useAnalysisJob } from "../lib/stream";
import type { Meta } from "../lib/types";
import { TopBar, useToast } from "../components/chrome";
import { LandFlags, LandUseBars } from "../components/land";
import { MapView, type MapShape } from "../components/MapView";
import { FactorBars, HistoryChart, ScoreDial, SeasonChips, Timelapse } from "../components/science";
import { useSession } from "../lib/session";

type Mode = "farm" | "land";

const STAGES: Record<string, string> = {
  search: "Searching the archive",
  optical: "Reading photos",
  radar: "Reading radar",
  neighbours: "Comparing neighbours",
  landcover: "Land-cover maps",
  rainfall: "Rainfall records",
  done: "Done",
};

export function Explore() {
  const toast = useToast();
  const { user } = useSession();
  const { data: meta } = useQuery({ queryKey: ["meta"], queryFn: () => api<Meta>("/meta") });
  const { state, start, reset } = useAnalysisJob();
  const [drawing, setDrawing] = useState(false);
  const [polygon, setPolygon] = useState<Polygon | null>(null);
  const [crop, setCrop] = useState<string>("");
  const [params, setParams] = useSearchParams();
  const mode: Mode = params.get("mode") === "land" ? "land" : "farm";
  const setMode = (m: Mode) => setParams(m === "land" ? { mode: "land" } : {}, { replace: true });

  // The stream ends with the scored analysis and an offer for every crop, so switching crops needs no request.
  const result = state.result;
  const offer = result ? (result.offers?.[crop] ?? result.offer) : null;
  const land = useQuery({
    queryKey: ["land", result?.id],
    queryFn: () => api<LandReport & { analysisId: string }>(`/analyses/${result!.id}/land`),
    enabled: mode === "land" && !!result?.ready,
    staleTime: Infinity,
  });

  const run = (p: Polygon) => {
    setPolygon(p);
    setDrawing(false);
    setCrop("maize");
    void start(p, { crop: "maize" });
    window.scrollTo({ top: 0, behavior: "smooth" });
  };

  // A link can carry the plot (?plot=lng,lat;lng,lat;…), so a demo opens straight on a field read in the last week.
  useEffect(() => {
    const pts = (params.get("plot") ?? "").split(";").map((p) => p.split(",").map(Number));
    if (pts.length >= 3 && pts.every((p) => p.length === 2 && p.every(Number.isFinite))) run(polygonFrom(pts as [number, number][]));
    // Only on arrival: drawing a new field later must not be overridden by the link.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (state.status === "error" && state.error) toast(state.error, true);
  }, [state.status, state.error, toast]);

  const shapes: MapShape[] = useMemo(() => (polygon ? [{ id: "current", polygon, outline: true, tooltip: "Your field" }] : []), [polygon]);

  const running = state.status === "starting" || state.status === "running";
  const p = state.progress;
  const clearSoFar = state.observations.filter((o) => o.clear).length;
  const firstYear = 2018;

  const clearAll = () => {
    reset();
    setPolygon(null);
    if (params.has("plot")) setMode(mode);
  };

  return (
    <div>
      <TopBar
        links={[
          { to: "/", label: "Home", end: true },
          { to: "/explore", label: "Explore" },
          { to: "/console", label: "Console" },
        ]}
        cta={{ to: user ? "/console" : "/login", label: user ? "Console" : "Sign in" }}
      />

      <section className="ruled" style={{ gridTemplateColumns: "minmax(0, 1.5fr) minmax(340px, 1fr)", minHeight: "min(72vh, 720px)" }}>
        <div style={{ position: "relative", minHeight: 420 }}>
          <MapView
            shapes={shapes}
            center={[10.2, 7.6]}
            zoom={7}
            drawing={drawing}
            onDraw={(poly) => run(poly)}
            onCancelDraw={() => setDrawing(false)}
          />
        </div>

        <aside className="stack" style={{ maxHeight: "min(72vh, 720px)", overflowY: "auto" }}>
          {state.status === "idle" && !drawing && (
            <>
              <div className="pad-lg stack gap-16" style={{ borderBottom: "1px solid var(--rule)" }}>
                <div className="row gap-8" role="tablist" aria-label="What to check">
                  <button role="tab" aria-selected={mode === "farm"} className={`btn small ${mode === "farm" ? "" : "ghost"}`} onClick={() => setMode("farm")}>
                    Farm loan
                  </button>
                  <button role="tab" aria-selected={mode === "land"} className={`btn small ${mode === "land" ? "" : "ghost"}`} onClick={() => setMode("land")}>
                    Land check
                  </button>
                </div>
                {mode === "farm" ? (
                  <>
                    <h1 className="display d-md">Is this a farm? Ask the satellites.</h1>
                    <p className="muted">Draw any field in Nigeria. SkyScore reads every satellite photo of it since 2018 and scores it the way the bank would.</p>
                  </>
                ) : (
                  <>
                    <h1 className="display d-md">What has this land been used for?</h1>
                    <p className="muted">
                      Draw any plot in Nigeria. SkyScore reads its land-cover maps for every year since 2017 and every satellite photo since 2018: building, farming, flooding, and whether it
                      overlaps a field someone has already registered.
                    </p>
                  </>
                )}
                <button className="btn lime" onClick={() => setDrawing(true)}>
                  {mode === "farm" ? "Draw a field on the map" : "Draw a plot on the map"} <span className="arrow">→</span>
                </button>
              </div>
              <div className="pad-lg stack gap-8">
                <span className="label faint">Try it on</span>
                <p className="muted" style={{ fontSize: 14 }}>
                  {mode === "farm"
                    ? "A field you know is farmed every year, then a patch of town or bush: land that has never been farmed is caught as a ghost farm."
                    : "A plot in a growing town, then one near a river: the check shows when building started and which rainy seasons left standing water."}
                </p>
              </div>
            </>
          )}

          {drawing && (
            <div className="pad-lg stack gap-16">
              <span className="label sq">Draw your field</span>
              <h2 className="display d-md">Zoom in on farmland, then tap each corner.</h2>
              <p className="muted">Fields between 0.05 and 50 hectares, anywhere in Nigeria. A new field takes about a minute to read; one analysed in the last week appears at once.</p>
              <button className="btn ghost" onClick={() => setDrawing(false)}>
                Cancel
              </button>
            </div>
          )}

          {(running || state.status === "done" || state.status === "error") && (
            <div className="stack">
              <div className="pad-lg stack gap-12" style={{ borderBottom: "1px solid var(--rule)" }}>
                <span className="label sq">Your field</span>
                <div className="row gap-16" style={{ alignItems: "baseline" }}>
                  <span className="display d-lg num">{state.observations.length}</span>
                  <span className="label muted">
                    photos read
                    <br />
                    {clearSoFar} clear enough to use
                  </span>
                </div>
                {running && (
                  <>
                    <div className="loading-bar" />
                    <span className="label">
                      {STAGES[p?.stage ?? "search"] ?? p?.stage} {p && p.total > 1 ? `· ${p.done}/${p.total}` : ""}
                    </span>
                    <ul className="stack gap-4" style={{ listStyle: "none", padding: 0, margin: 0 }}>
                      {state.messages.slice(-4).map((m, i) => (
                        <li key={i} className="mono faint" style={{ fontSize: 12 }}>
                          › {m}
                        </li>
                      ))}
                    </ul>
                  </>
                )}
                {state.status === "error" && <p className="err">{state.error}</p>}
              </div>
              {result?.ready && mode === "farm" && (
                <div className="pad-lg stack gap-16" style={{ borderBottom: "1px solid var(--rule)", alignItems: "center" }}>
                  <ScoreDial score={result.score.score} band={result.score.band} decision={result.score.decision} ghost={result.score.ghost} />
                  <p className="center lead" style={{ maxWidth: 360 }}>
                    {result.score.headline}
                  </p>
                </div>
              )}
              {result?.ready && mode === "land" && (
                <div className="pad-lg stack gap-16" style={{ borderBottom: "1px solid var(--rule)" }}>
                  <span className="label sq">Land check · {ha(result.areaHa)}</span>
                  {land.data ? (
                    <>
                      <p className="lead">{land.data.headline}</p>
                      <LandFlags flags={land.data.flags} />
                      <p className="faint" style={{ fontSize: 12 }}>
                        Evidence for an officer, not a decision. Satellites show how land is used, not who owns it.
                      </p>
                    </>
                  ) : land.isError ? (
                    <p className="err">The land check didn't load. Try again.</p>
                  ) : (
                    <div className="loading-bar" />
                  )}
                </div>
              )}
              <div className="pad row gap-8 wrap">
                <button className="btn ghost small" onClick={clearAll}>
                  {mode === "farm" ? "Try another field" : "Check another plot"}
                </button>
                {result?.ready && mode === "farm" && user && (user.role === "agent" || user.role === "officer" || user.role === "admin") && (
                  <Link className="btn small" to="/console/farmers/new">
                    Register this farm <span className="arrow">→</span>
                  </Link>
                )}
              </div>
            </div>
          )}
        </aside>
      </section>

      {(running || state.status === "done") && (
        <section className="ruled">
          <div className="pad-lg stack gap-16">
            <div className="row between wrap gap-12">
              <span className="label sq">Eight years of greenness · each dot is one satellite photo</span>
              <span className="label faint">● clear · ○ cloudy · shaded = rainy season (lime: farmed, amber: unclear)</span>
            </div>
            <HistoryChart
              optical={result?.ready ? result.series.optical : state.observations}
              seasons={result?.ready ? result.seasons : state.seasons}
              radar={result?.ready ? result.series.radar : undefined}
              from={`${firstYear}-01-01`}
              to={new Date().toISOString().slice(0, 10)}
              height={260}
            />
            <SeasonChips seasons={result?.ready ? result.seasons : state.seasons} live={running} />
          </div>
        </section>
      )}

      {result?.ready && mode === "land" && (
        <section className="ruled">
          <div className="pad-lg stack gap-16">
            <div className="row between wrap gap-12">
              <span className="label sq">Land use each year · share of the plot</span>
              <span className="label faint">Impact Observatory land cover, 10 m</span>
            </div>
            {land.data ? <LandUseBars years={land.data.years} /> : <div className="loading-bar" />}
          </div>
        </section>
      )}

      {result?.ready && (
        <>
          {mode === "farm" && (
          <section className="ruled cols-3">
            <div className="pad-lg stack gap-16">
              <span className="label sq">Why this score</span>
              <FactorBars factors={result.score.factors} />
            </div>
            <div className="pad-lg stack gap-16">
              <span className="label sq">Strengths</span>
              <ul className="bullets">
                {result.score.strengths.map((s) => (
                  <li key={s} style={{ textTransform: "none", fontFamily: "var(--sans)", fontSize: 14, letterSpacing: 0 }}>
                    {s}
                  </li>
                ))}
              </ul>
              <span className="label sq" style={{ marginTop: 16 }}>
                Concerns
              </span>
              {result.score.concerns.length ? (
                <ul className="stack gap-8" style={{ paddingLeft: 18, margin: 0 }}>
                  {result.score.concerns.map((s) => (
                    <li key={s} style={{ fontSize: 14 }}>
                      {s}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="muted">None.</p>
              )}
              <p className="faint" style={{ fontSize: 12, marginTop: "auto" }}>
                Scored for a typical applicant (BVN verified, trained, member of a verified collective, first loan). Confidence: {words(result.score.confidence)}.
              </p>
            </div>
            <div className="pad-lg stack gap-16">
              <div className="row between">
                <span className="label sq">The offer</span>
                <select className="select" style={{ width: "auto", padding: "6px 8px" }} value={crop} onChange={(e) => setCrop(e.target.value)} aria-label="Crop">
                  {(meta?.crops ?? []).map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              {offer?.eligible ? (
                <>
                  <div className="row between" style={{ alignItems: "baseline" }}>
                    <span className="display d-md num">{naira(offer.principal)}</span>
                    <span className="label faint">in inputs</span>
                  </div>
                  <table className="table">
                    <tbody>
                      {offer.items.map((i) => (
                        <tr key={i.key}>
                          <td>
                            {i.qty} × {i.name}
                            <div className="label faint">
                              {i.unit} · tranche {i.tranche}
                            </div>
                          </td>
                          <td className="r num">{naira(i.amount)}</td>
                        </tr>
                      ))}
                      <tr>
                        <td className="muted">Interest + insurance</td>
                        <td className="r num">{naira(offer.interest + offer.insurance)}</td>
                      </tr>
                      <tr>
                        <td style={{ fontWeight: 600 }}>Repay after harvest</td>
                        <td className="r num" style={{ fontWeight: 600 }}>
                          {naira(offer.totalRepayable)}
                        </td>
                      </tr>
                    </tbody>
                  </table>
                  <p className="muted" style={{ fontSize: 13 }}>
                    {ha(offer.financedHa)} financed · expected harvest {naira(offer.expectedRevenue)} · repayment is {pct(offer.repaymentToRevenue)} of it.
                  </p>
                </>
              ) : (
                <p className="muted">{offer?.reason ?? "No offer for this field."}</p>
              )}
            </div>
          </section>
          )}

          <section className="ruled">
            <div className="pad-lg stack gap-16">
              <span className="label sq">{mode === "farm" ? "The field" : "The plot"} from space, dry season and rainy season each year</span>
              <Timelapse frames={result.frames} columns={6} />
            </div>
          </section>

          <section className="ruled cols-3">
            <div className="pad-lg stack gap-12">
              <span className="label sq">Land cover</span>
              {Object.entries(result.landCover.worldCoverClasses)
                .sort((a, b) => b[1] - a[1])
                .slice(0, 5)
                .map(([k, v]) => (
                  <div key={k} className="row between">
                    <span>{k}</span>
                    <span className="mono num">{pct(v)}</span>
                  </div>
                ))}
              <span className="label faint">ESA WorldCover 2021</span>
            </div>
            <div className="pad-lg stack gap-12">
              <span className="label sq">Against the neighbours</span>
              {result.neighbours.slice(-5).map((n) => (
                <div key={n.season} className="row between gap-12">
                  <span className="mono">{n.season}</span>
                  <span style={{ fontSize: 14 }}>
                    greener than <b className="num">{pct(n.percentile)}</b> of the land around it
                  </span>
                </div>
              ))}
              {!result.neighbours.length && <p className="muted">No clear peak-season photo to compare.</p>}
            </div>
            <div className="pad-lg stack gap-12">
              <span className="label sq">Sources</span>
              <ul className="stack gap-4" style={{ paddingLeft: 16, margin: 0 }}>
                {result.sources.map((s) => (
                  <li key={s} className="muted" style={{ fontSize: 13 }}>
                    {s}
                  </li>
                ))}
              </ul>
              <span className="label faint">
                {result.photosFound} photos on record · {result.clearPhotos} clear · {result.radarPasses} radar passes
              </span>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
