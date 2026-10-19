// One application: the satellite evidence, the score and the offer, and the officer's or agent's next step.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { api, errorText, post } from "../../lib/api";
import { ago, date, ha, naira, pct, words } from "../../lib/format";
import { useSession } from "../../lib/session";
import type { Analysis, Application, Loan } from "../../lib/types";
import { Loading, Modal, Pill, useToast } from "../../components/chrome";
import { MapView } from "../../components/MapView";
import { FactorBars, HistoryChart, ScoreDial, SeasonChips, Timelapse } from "../../components/science";
import { PageHead } from "./Layout";

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const month = (m: number | undefined) => (m ? MONTHS[m - 1] : "");

/** What the harvest is worth when the farmer sells to repay, and what storing it would earn. */
export function HarvestValue({ offer }: { offer: NonNullable<Application["offer"]> }) {
  if (!offer.saleMonth)
    return (
      <p className="muted" style={{ fontSize: 13 }}>
        Expected harvest {naira(offer.expectedRevenue)}; repayment is {pct(offer.repaymentToRevenue)} of it.
      </p>
    );
  const gain = offer.bestRevenue > offer.expectedRevenue ? Math.round((offer.bestRevenue / offer.expectedRevenue - 1) * 100) : 0;
  return (
    <p className="muted" style={{ fontSize: 13 }}>
      Expected harvest {naira(offer.expectedRevenue)} at {month(offer.saleMonth)} prices, when the farmer sells to repay; repayment is {pct(offer.repaymentToRevenue)} of it.
      {gain > 0 ? ` Stored until ${month(offer.bestMonth)}, the same harvest would fetch ${naira(offer.bestRevenue)} (+${gain}%).` : ""}
    </p>
  );
}

export function OfferTable({ offer }: { offer: NonNullable<Application["offer"]> }) {
  return (
    <table className="table">
      <tbody>
        {offer.items.map((i) => (
          <tr key={i.key}>
            <td>
              {i.qty} × {i.name}
              <div className="label faint">
                {i.unit} · {naira(i.unitPrice)} each · tranche {i.tranche}
              </div>
            </td>
            <td className="r num">{naira(i.amount)}</td>
          </tr>
        ))}
        <tr>
          <td className="muted">Tranche 1 at signing · tranche 2 after green-up</td>
          <td className="r num">
            {naira(offer.tranche1)} + {naira(offer.tranche2)}
          </td>
        </tr>
        <tr>
          <td className="muted">Flat interest + crop insurance</td>
          <td className="r num">
            {naira(offer.interest)} + {naira(offer.insurance)}
          </td>
        </tr>
        <tr>
          <td style={{ fontWeight: 600 }}>Repay by {date(offer.dueDate)}</td>
          <td className="r num" style={{ fontWeight: 600 }}>
            {naira(offer.totalRepayable)}
          </td>
        </tr>
      </tbody>
    </table>
  );
}

export function ApplicationDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useSession();
  const { data: a } = useQuery({
    queryKey: ["application", id],
    queryFn: () => api<Application>(`/applications/${id}`),
    refetchInterval: (q) => (q.state.data?.status === "ANALYZING" ? 1500 : false),
  });
  const { data: an } = useQuery({
    queryKey: ["farm-analysis", a?.farm?.id, a?.analysisId, a?.status],
    queryFn: () => api<Analysis>(`/farms/${a!.farm!.id}/analysis`),
    enabled: !!a?.farm?.id && !!a.analysisId && a.status !== "ANALYZING",
  });
  const [decide, setDecide] = useState<"approve" | "decline" | null>(null);
  const [note, setNote] = useState("");
  const [otp, setOtp] = useState("");
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [paper, setPaper] = useState(false);
  const [formRef, setFormRef] = useState("");
  const [returning, setReturning] = useState(false);
  const [busy, setBusy] = useState(false);

  if (!a) return <Loading />;
  const officer = user?.role === "officer" || user?.role === "admin";
  const sc = a.assessment?.score;
  const refresh = () => qc.invalidateQueries();
  // What still has to hold before the offer can become a loan (collective, arrears, limit, land evidence, lease).
  const failing = (a.readiness ?? []).filter((c) => !c.ok);
  const blocked = failing.length > 0;
  const blockedWhy = blocked ? `Before the loan can open: ${failing.map((c) => c.label.toLowerCase()).join(", ")}.` : undefined;
  const fixAt = (key: string) =>
    ["collective", "standing", "exposure"].includes(key) ? (a.collective ? `/console/collectives/${a.collective.id}` : null) : a.farmer ? `/console/farmers/${a.farmer.id}` : null;

  const act = async (fn: () => Promise<unknown>, ok?: string) => {
    setBusy(true);
    try {
      await fn();
      if (ok) toast(ok);
      await refresh();
    } catch (e) {
      toast(errorText(e), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHead label={`Application · ${a.seasonYear} season · ${a.cropLabel}${a.companionLabel ? ` with ${a.companionLabel.toLowerCase()}` : ""}`} title={a.farmer?.name ?? "Application"}>
        <Pill status={a.status} />
        {a.ghost && <Pill status="GHOST" label="ghost farm" />}
        {a.status === "REVIEW" && officer && (
          <>
            <button className="btn lime" onClick={() => setDecide("approve")} disabled={busy}>
              Approve <span className="arrow">→</span>
            </button>
            <button className="btn ghost" onClick={() => setDecide("decline")} disabled={busy}>
              Decline
            </button>
          </>
        )}
        {a.status === "APPROVED" && (
          <button
            className="btn"
            disabled={busy || blocked}
            title={blockedWhy}
            onClick={() =>
              act(async () => {
                const r = await post<{ to: string }>(`/applications/${a.id}/otp`);
                setSentTo(r.to);
                toast(`Code sent to ${r.to}.`);
              })
            }
          >
            Text the farmer a consent code <span className="arrow">→</span>
          </button>
        )}
        {a.status === "APPROVED" && !a.consentForm && (
          <button className="btn ghost" disabled={busy || (officer && blocked)} title={officer ? blockedWhy : undefined} onClick={() => setPaper(true)}>
            {officer ? "Record signed consent form" : "Capture signed consent form"}
          </button>
        )}
        {officer && ["REVIEW", "APPROVED", "DECLINED", "ERROR"].includes(a.status) && (
          <button className="btn ghost" disabled={busy} onClick={() => act(() => post(`/applications/${a.id}/rescore`), "Re-scored with the current credit policy.")}>
            Re-score
          </button>
        )}
        {a.loanId && (
          <Link className="btn lime" to={`/console/loans/${a.loanId}`}>
            Open loan <span className="arrow">→</span>
          </Link>
        )}
      </PageHead>

      {a.status === "ANALYZING" && (
        <div className="pad-lg stack gap-12" style={{ borderBottom: "1px solid var(--rule)" }}>
          <div className="loading-bar" />
          <p className="lead">Reading this field's satellite history…</p>
        </div>
      )}

      {a.readiness && (
        <section className="ruled">
          <div className={`pad-lg stack gap-12 ${blocked ? "" : "fogbg"}`}>
            <div className="row between wrap gap-8">
              <span className="label sq">Before the loan opens</span>
              <span className="label faint">
                {blocked ? `${failing.length} to put right; no voucher is issued until then` : "All clear: the farmer can accept the offer"}
              </span>
            </div>
            {a.readiness.map((c) => {
              const to = !c.ok ? fixAt(c.key) : null;
              return (
                <div key={c.key} className="row gap-12 wrap" style={{ alignItems: "baseline", fontSize: 14, borderBottom: "1px solid var(--rule)", paddingBottom: 8 }}>
                  <Pill status={c.ok ? "VERIFIED" : "DECLINED"} label={c.ok ? "done" : "to do"} />
                  <span style={{ minWidth: 210, fontWeight: 500 }}>{c.label}</span>
                  <span className="muted" style={{ flex: "1 1 320px" }}>
                    {c.detail}
                  </span>
                  {to && (
                    <Link to={to} className="label">
                      Go to it →
                    </Link>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {a.status === "APPROVED" && a.consentForm && (
        <div className="row between wrap gap-12 pad-lg accent">
          <span className="stack gap-4">
            <span className="label">Signed consent form waiting{officer ? " for you" : " for a loan officer"}</span>
            <span style={{ fontSize: 17 }}>
              Form {a.consentForm.ref}, captured {a.consentForm.byName ? `by ${a.consentForm.byName} ` : ""}
              {a.consentForm.at ? ago(a.consentForm.at) : ""}. Check the paper form, then open the loan.
            </span>
          </span>
          {officer && (
            <span className="row gap-8">
              <button
                className="btn"
                disabled={busy || a.consentForm.by === user?.id || blocked}
                title={a.consentForm.by === user?.id ? "Someone else must confirm a form you captured." : blockedWhy}
                onClick={() =>
                  act(async () => {
                    const r = await post<{ loan: Loan }>(`/applications/${a.id}/consent-form`, { formRef: a.consentForm!.ref });
                    toast(`Loan created. Voucher ${r.loan.vouchers[0]?.code} issued.`);
                    nav(`/console/loans/${r.loan.id}`);
                  })
                }
              >
                Confirm and open the loan <span className="arrow">→</span>
              </button>
              <button className="btn ghost" disabled={busy} onClick={() => setReturning(true)}>
                Send back
              </button>
            </span>
          )}
        </div>
      )}

      {(a.status === "APPROVED" && (a.otpPending || sentTo)) && (
        <form
          className="row gap-12 wrap pad-lg accent"
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              const loan = await post<Loan>(`/applications/${a.id}/accept`, { otp });
              toast(`Loan created. Voucher ${loan.vouchers[0]?.code} sent to the farmer.`);
              nav(`/console/loans/${loan.id}`);
            });
          }}
        >
          <span className="label">The farmer reads you the 6-digit code from their SMS</span>
          <input className="input big" style={{ maxWidth: 220 }} inputMode="numeric" maxLength={6} value={otp} onChange={(e) => setOtp(e.target.value.replace(/\D/g, ""))} placeholder="000000" aria-label="Consent code" />
          <button className="btn" disabled={otp.length !== 6 || busy}>
            Accept the offer <span className="arrow">→</span>
          </button>
        </form>
      )}

      {sc && (
        <section className="ruled cols-3">
          <div className="pad-lg stack gap-16" style={{ alignItems: "center" }}>
            <ScoreDial score={sc.score} band={sc.band} decision={sc.decision} ghost={sc.ghost} />
            <p className="center lead">{sc.headline}</p>
            <span className="label faint">
              Judged as at {date(a.assessment!.asOf)} · confidence {words(sc.confidence)}
            </span>
          </div>
          <div className="pad-lg stack gap-12">
            <span className="label sq">Factors</span>
            <FactorBars factors={sc.factors} />
          </div>
          <div className="pad-lg stack gap-12">
            <span className="label sq">Concerns</span>
            {sc.concerns.length ? (
              <ul className="stack gap-8" style={{ paddingLeft: 18, margin: 0 }}>
                {sc.concerns.map((c) => (
                  <li key={c}>{c}</li>
                ))}
              </ul>
            ) : (
              <p className="muted">None.</p>
            )}
            <span className="label sq" style={{ marginTop: 12 }}>
              Strengths
            </span>
            <ul className="bullets">
              {sc.strengths.map((c) => (
                <li key={c} style={{ textTransform: "none", fontFamily: "var(--sans)", fontSize: 14, letterSpacing: 0 }}>
                  {c}
                </li>
              ))}
            </ul>
            {a.officerNote && (
              <div className="fogbg pad" style={{ marginTop: 12 }}>
                <span className="label">Officer's note · {date(a.decidedAt)}</span>
                <p style={{ marginTop: 6 }}>{a.officerNote}</p>
              </div>
            )}
          </div>
        </section>
      )}

      <section className="ruled cols-3">
        <div className="pad-lg stack gap-12">
          <span className="label sq">Farmer</span>
          {a.farmer && (
            <>
              <Link to={`/console/farmers/${a.farmer.id}`} className="d-sm">
                {a.farmer.name} →
              </Link>
              <div className="stack gap-4 muted" style={{ fontSize: 14 }}>
                <span>
                  {a.farmer.gender ?? ""} {a.farmer.age ? `· ${a.farmer.age} years` : ""} · {a.farmer.phone}
                </span>
                <span>{a.farmer.hub ? `Trained at ${a.farmer.hub}` : "No training hub"}</span>
                {a.collective ? (
                  <Link to={`/console/collectives/${a.collective.id}`}>
                    Borrowing through {a.collective.name} ({a.collective.status === "VERIFIED" ? "verified" : a.collective.status === "PENDING" ? "awaiting verification" : "suspended"}) →
                  </Link>
                ) : (
                  <span className="err">No collective: farmers borrow through one</span>
                )}
              </div>
              <div className="row gap-8 wrap">
                <Pill status={a.farmer.bvnVerified ? "VERIFIED" : "PENDING"} label={a.farmer.bvnVerified ? `BVN ${a.farmer.bvnMasked}` : "BVN not verified"} />
                {a.farmer.trained && <Pill status="HEALTHY" label="trained" />}
                {a.farmer.priorOnTimeLoans > 0 && <Pill status="REPAID" label={`${a.farmer.priorOnTimeLoans} loan repaid`} />}
              </div>
            </>
          )}
        </div>
        <div className="pad-lg stack gap-12 span-2">
          <span className="label sq">The offer</span>
          {a.offer?.eligible ? (
            <>
              <div className="row between" style={{ alignItems: "baseline" }}>
                <span className="display d-md num">{naira(a.offer.principal)}</span>
                <span className="label faint">
                  {a.cropLabel}
                  {a.companionLabel ? ` with ${a.companionLabel.toLowerCase()}` : ""} · {ha(a.offer.financedHa)} financed
                  {a.offer.capReason === "affordability"
                    ? " · held to what the harvest can repay"
                    : a.offer.capApplied
                      ? ` · limit ${naira(a.offer.cap)} at this step of the ladder`
                      : ""}
                </span>
              </div>
              <OfferTable offer={a.offer} />
              <HarvestValue offer={a.offer} />
              <p className="muted" style={{ fontSize: 13 }}>
                Green-up check between {date(a.offer.greenupCheckFrom)} and {date(a.offer.greenupCheckBy)}.
              </p>
            </>
          ) : (
            <p className="muted">{a.offer?.reason ?? "No offer."}</p>
          )}
        </div>
      </section>

      {an?.ready && (
        <>
          <section className="ruled">
            <div className="pad-lg stack gap-16">
              <div className="row between wrap gap-12">
                <span className="label sq">The field's farming record · {an.photosFound} photos on record, {an.clearPhotos} clear</span>
                <span className="label faint">Sentinel-1 and Sentinel-2 · judged {ago(an.asOf)}</span>
              </div>
              <SeasonChips seasons={a.assessment?.seasons ?? an.seasons} />
              <HistoryChart optical={an.series.optical} seasons={a.assessment?.seasons ?? an.seasons} radar={an.series.radar} height={240} />
            </div>
          </section>
          <section className="ruled" style={{ gridTemplateColumns: "minmax(0,1fr) minmax(0,1.4fr)" }}>
            <div style={{ position: "relative", minHeight: 420 }}>
              <MapView shapes={[{ id: "f", polygon: an.polygon, outline: true, tooltip: a.farm?.name }]} />
            </div>
            <div className="pad-lg stack gap-12">
              <span className="label sq">Time-lapse</span>
              <Timelapse frames={an.frames} columns={5} />
            </div>
          </section>
        </>
      )}

      {a.events && (
        <section className="ruled">
          <div className="pad-lg stack gap-8">
            <span className="label sq">History</span>
            {a.events.map((e) => (
              <div key={e.id} className="row gap-16" style={{ borderBottom: "1px solid var(--rule)", padding: "10px 0", alignItems: "flex-start" }}>
                <span className="label faint" style={{ width: 150, flex: "none" }}>
                  {date(e.created_at)}
                </span>
                <span>{e.message}</span>
              </div>
            ))}
          </div>
        </section>
      )}

      {decide && (
        <Modal title={decide === "approve" ? "Approve application" : "Decline application"} onClose={() => setDecide(null)}>
          <form
            className="stack gap-16"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => post(`/applications/${a.id}/decision`, { action: decide, note }), decide === "approve" ? "Approved. The farmer has been told by SMS." : "Declined.").then(() => setDecide(null));
            }}
          >
            <p className="muted">{decide === "approve" ? "Record why you're approving despite the concerns (agent visit, documents, references)." : "Record why. The farmer is told by SMS how to qualify next season."}</p>
            <textarea className="input" rows={4} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Note for the file" required />
            <button className={`btn ${decide === "approve" ? "lime" : "danger"}`} disabled={busy || !note.trim()}>
              {decide === "approve" ? "Approve" : "Decline"} <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}

      {paper && (
        <Modal title="Signed consent form" onClose={() => setPaper(false)}>
          <form
            className="stack gap-16"
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                const r = await post<{ status: string; loan?: Loan }>(`/applications/${a.id}/consent-form`, { formRef });
                setPaper(false);
                if (r.loan) {
                  toast(`Loan created. Voucher ${r.loan.vouchers[0]?.code} issued.`);
                  nav(`/console/loans/${r.loan.id}`);
                } else toast("Consent form sent to a loan officer to confirm.");
              });
            }}
          >
            <p className="muted">
              {officer
                ? "Use this when the farmer signed the loan consent form in person at a branch or hub. Enter the form's reference number; it is kept with the loan's history."
                : "Enter the reference of the consent form the farmer signed. A loan officer checks the form and opens the loan."}
            </p>
            <input className="input" value={formRef} onChange={(e) => setFormRef(e.target.value)} placeholder="Form reference, e.g. CF-2026-0042" required minLength={3} aria-label="Form reference" />
            <button className="btn lime" disabled={busy || formRef.trim().length < 3}>
              {officer ? "Accept the offer" : "Send to a loan officer"} <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}

      {returning && a.consentForm && (
        <Modal title={`Send form ${a.consentForm.ref} back`} onClose={() => setReturning(false)}>
          <form
            className="stack gap-16"
            onSubmit={(e) => {
              e.preventDefault();
              void act(() => post(`/applications/${a.id}/consent-form/return`, { note }), "Sent back to the field agent.").then(() => setReturning(false));
            }}
          >
            <p className="muted">Say what's wrong with the form, for example unsigned, unreadable, or the wrong person. The agent captures it again.</p>
            <textarea className="input" rows={3} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Reason" required />
            <button className="btn danger" disabled={busy || note.trim().length < 3}>
              Send back <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
