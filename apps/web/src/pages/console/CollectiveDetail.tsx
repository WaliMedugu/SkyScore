// One collective: registration, executives, its members' book and joint responsibility for arrears.
import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate, useParams } from "react-router";
import { api, errorText, post } from "../../lib/api";
import { ago, date, ha, naira, nairaShort, words } from "../../lib/format";
import { useSession } from "../../lib/session";
import type { CollectiveDetail as Detail } from "../../lib/types";
import { Loading, Modal, Pill, useToast } from "../../components/chrome";
import { CollectiveForm, STATUS_LABEL } from "./Collectives";
import { PageHead } from "./Layout";

const ROLE: Record<string, string> = { CHAIR: "Chair", SECRETARY: "Secretary", TREASURER: "Treasurer", MEMBER: "Member" };

export function CollectiveDetail() {
  const { id = "" } = useParams();
  const nav = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useSession();
  const officer = user?.role === "officer" || user?.role === "admin";
  const { data: c } = useQuery({ queryKey: ["collective", id], queryFn: () => api<Detail>(`/collectives/${id}`) });
  const [editing, setEditing] = useState(false);
  const [action, setAction] = useState<"verify" | "suspend" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!c) return <Loading />;

  const act = async () => {
    if (!action) return;
    setBusy(true);
    try {
      await post(`/collectives/${c.id}/${action}`, { note: note.trim() || undefined });
      toast(action === "verify" ? `${c.name} verified: its members' loans can open.` : `${c.name} suspended.`);
      setAction(null);
      setNote("");
      await qc.invalidateQueries();
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  const b = c.book;
  const owedInArrears = b.arrears.reduce((a, x) => a + x.owed, 0);
  const women = c.members.filter((m) => m.gender === "female").length;
  const ownRegistration = !!user && c.createdBy === user.id;
  const company = c.kind === "COMPANY";

  return (
    <div>
      <PageHead label={`Collective · ${c.kindLabel}`} title={c.name}>
        <Pill status={c.status} label={STATUS_LABEL[c.status]} />
        <button className="btn ghost" onClick={() => setEditing(true)}>
          Edit details
        </button>
        {officer && c.status !== "VERIFIED" && (
          <button className="btn lime" onClick={() => setAction("verify")} disabled={ownRegistration} title={ownRegistration ? "You registered this collective: another officer verifies it." : undefined}>
            {c.status === "SUSPENDED" ? "Reinstate" : "Verify registration"} <span className="arrow">→</span>
          </button>
        )}
        {officer && c.status !== "SUSPENDED" && (
          <button className="btn ghost" onClick={() => setAction("suspend")}>
            Suspend
          </button>
        )}
        <button className="btn ghost" onClick={() => nav(`/console/farmers/new?collective=${c.id}`)}>
          Register a member
        </button>
      </PageHead>

      {c.status === "PENDING" && (
        <section className="ruled">
          <div className="pad-lg fogbg" style={{ fontSize: 14, lineHeight: 1.6 }}>
            <strong>Awaiting verification.</strong> Members can apply and be scored, but no loan opens until an officer has seen the registration certificate and verified it
            here{ownRegistration ? " (another officer: you registered it)" : ""}. {c.statusNote}
          </div>
        </section>
      )}
      {c.status === "SUSPENDED" && (
        <section className="ruled">
          <div className="pad-lg" style={{ background: "color-mix(in srgb, var(--stress) 14%, transparent)", fontSize: 14 }}>
            <strong>Suspended</strong>
            {c.statusNote ? `: ${c.statusNote}` : "."} Its members can't apply until an officer reinstates it.
          </div>
        </section>
      )}
      {b.arrears.length > 0 && (
        <section className="ruled">
          <div className="pad-lg stack gap-8" style={{ background: "color-mix(in srgb, var(--stress) 14%, transparent)" }}>
            <span style={{ fontWeight: 500 }}>
              {b.arrears.length === 1 ? "1 member owes" : `${b.arrears.length} members owe`} {naira(owedInArrears)} past the due date. New loans for every member wait until
              it is cleared.
            </span>
            {b.arrears.map((a) => (
              <Link key={a.loanId} to={`/console/loans/${a.loanId}`} className="row between" style={{ fontSize: 14 }}>
                <span>
                  {a.name} · due {date(a.dueDate)}
                </span>
                <span className="num">{naira(a.owed)} →</span>
              </Link>
            ))}
            <span className="muted" style={{ fontSize: 13 }}>
              The collective can pay on a member's behalf from its own account: record it on the member's loan as a payment by the collective.
            </span>
          </div>
        </section>
      )}

      <section className="ruled cols-4">
        <div className="kpi block">
          <span className="v num">
            {c.members.length}
            {c.membersDeclared ? <small>/ {c.membersDeclared}</small> : null}
          </span>
          <span className="label k">
            Members with SkyScore{c.membersDeclared ? " / on its register" : ""} · {women} {women === 1 ? "woman" : "women"}
          </span>
        </div>
        <div className="kpi">
          <span className="v num">{nairaShort(b.exposure)}</span>
          <span className="label k">
            Owed on {b.openLoans} open loan{b.openLoans === 1 ? "" : "s"}, of the {nairaShort(b.limit)} a collective may carry
          </span>
        </div>
        <div className="kpi accent">
          <span className="v num">
            {b.closedLoans ? b.onTimeLoans : "—"}
            {b.closedLoans ? <small>/ {b.closedLoans}</small> : null}
          </span>
          <span className="label k">Closed loans repaid on time</span>
        </div>
        <div className="kpi fogbg">
          <span className="v num">{nairaShort(b.lent)}</span>
          <span className="label k">Lent to its members so far</span>
        </div>
      </section>

      <section className="ruled cols-2">
        <div className="pad-lg stack gap-12">
          <span className="label sq">Registration</span>
          <dl className="stack gap-8" style={{ margin: 0, fontSize: 14 }}>
            {[
              ["Registered with", c.registrar],
              ["Number", c.regNo],
              ["Registered on", c.registeredOn ? date(c.registeredOn) : null],
              ["Cooperative Verification Number", c.cvn],
              ["Members on its register", c.membersDeclared ? String(c.membersDeclared) : null],
              ["Where", [c.address, c.lga, c.state].filter(Boolean).join(", ") || null],
              ["Bank account", c.accountNo ? `${c.bankName ?? ""} ${c.accountNo}${c.accountName ? ` (${c.accountName})` : ""}` : null],
              ["Buys the members' harvest", c.offtaker],
              ["Verified", c.verifiedAt ? `${date(c.verifiedAt)}${c.verifiedByName ? ` by ${c.verifiedByName}` : ""}` : null],
            ].map(([k, v]) => (
              <div key={k} className="row between gap-12" style={{ borderBottom: "1px solid var(--rule)", paddingBottom: 6 }}>
                <dt className="muted">{k}</dt>
                <dd style={{ margin: 0, textAlign: "right" }}>{v ?? <span className="faint">not recorded</span>}</dd>
              </div>
            ))}
          </dl>
        </div>
        <div className="pad-lg stack gap-12">
          <span className="label sq">Executives</span>
          <p className="muted" style={{ fontSize: 14, margin: 0 }}>
            They confirm which member farms which field, and hear first when a member falls behind.
          </p>
          {[
            [company ? "Managing director" : "Chair", c.chairName, c.chairPhone],
            [company ? "Company secretary" : "Secretary", c.secretaryName, c.secretaryPhone],
          ].map(([role, name, phone]) => (
            <div key={role} className="row between" style={{ borderBottom: "1px solid var(--rule)", paddingBottom: 6, fontSize: 14 }}>
              <span className="muted">{role}</span>
              <span>{name ? `${name}${phone ? ` · ${phone}` : ""}` : <span className="faint">not recorded</span>}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="ruled">
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th>Member</th>
                <th>Role</th>
                <th className="r">Fields</th>
                <th>Land evidence</th>
                <th>Latest loan</th>
                <th className="r">Repaid on time</th>
              </tr>
            </thead>
            <tbody>
              {c.members.map((m) => (
                <tr key={m.id} className="click" onClick={() => nav(`/console/farmers/${m.id}`)}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{m.name}</div>
                    <div className="label faint">
                      {[m.gender, m.age ? `${m.age} years` : null, m.joinedAt ? `joined ${date(m.joinedAt)}` : null].filter(Boolean).join(" · ")}
                    </div>
                  </td>
                  <td style={{ fontSize: 13 }}>{ROLE[m.role] ?? m.role}</td>
                  <td className="r num">
                    {m.fields} · {ha(m.hectares)}
                  </td>
                  <td>
                    {m.fields === 0 ? (
                      <span className="faint">no field yet</span>
                    ) : m.landVerified === m.fields ? (
                      <Pill status="VERIFIED" label="checked" />
                    ) : m.landWaiting ? (
                      <Pill status="SUBMITTED" label={`${m.landWaiting} to check`} />
                    ) : (
                      <Pill status="PENDING" label={`${m.fields - m.landVerified} missing`} />
                    )}
                  </td>
                  <td>{m.latestLoan ? <Pill status={m.latestLoan.state === "REPAID" ? "REPAID" : m.latestLoan.state} label={words(m.latestLoan.state)} /> : <span className="faint">none</span>}</td>
                  <td className="r num">{m.repaidOnTime}</td>
                </tr>
              ))}
              {!c.members.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No members registered with SkyScore yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="ruled">
        <div className="pad-lg stack gap-8">
          <span className="label sq">History</span>
          {c.events.map((e) => (
            <div key={e.id} className="row between gap-12" style={{ fontSize: 14, borderBottom: "1px solid var(--rule)", paddingBottom: 6 }}>
              <span>{e.message}</span>
              <span className="label faint" style={{ whiteSpace: "nowrap" }}>
                {e.actor_name ?? "SkyScore"} · {ago(e.created_at)}
              </span>
            </div>
          ))}
          {!c.events.length && <p className="muted">Nothing recorded yet.</p>}
        </div>
      </section>

      {editing && (
        <CollectiveForm
          collective={c}
          onClose={() => setEditing(false)}
          onDone={async () => {
            setEditing(false);
            await qc.invalidateQueries();
          }}
        />
      )}
      {action && (
        <Modal title={action === "verify" ? (c.status === "SUSPENDED" ? `Reinstate ${c.name}` : `Verify ${c.name}`) : `Suspend ${c.name}`} onClose={() => setAction(null)}>
          <form
            className="stack gap-16"
            onSubmit={(e) => {
              e.preventDefault();
              void act();
            }}
          >
            {action === "verify" ? (
              <p className="muted">
                Check the registration certificate against what is recorded: {c.registrar ?? "registrar not recorded"}, number {c.regNo ?? "not recorded"}
                {c.kind === "COOPERATIVE" ? `, ${c.membersDeclared ?? "?"} members` : ""}. Once verified, its members' approved loans can open.
              </p>
            ) : (
              <p className="muted">Its members won't be able to apply until an officer reinstates it. Loans already open carry on.</p>
            )}
            <label className="field">
              <span className="label">{action === "verify" ? "Note (optional)" : "Why"}</span>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder={action === "verify" ? "e.g. Certificate seen at the hub" : "e.g. Executives can't be reached"} />
            </label>
            <button className={action === "verify" ? "btn lime" : "btn danger"} disabled={busy || (action === "suspend" && note.trim().length < 3)}>
              {action === "verify" ? "Verify" : "Suspend"} <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
