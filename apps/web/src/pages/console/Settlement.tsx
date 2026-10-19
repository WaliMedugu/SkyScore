// Settlement: payment instructions SkyScore sends the bank (dealer payments, insurance claims), confirmed with
// the bank's own reference once the money has moved.
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Link } from "react-router";
import { api, download, errorText, post } from "../../lib/api";
import { date, naira, words } from "../../lib/format";
import type { Payout } from "../../lib/types";
import { Empty, Loading, Modal, Pill, useToast } from "../../components/chrome";
import { PageHead } from "./Layout";

const TABS = ["PENDING", "SETTLED", "FAILED"] as const;

export function Settlement() {
  const qc = useQueryClient();
  const toast = useToast();
  const [tab, setTab] = useState<(typeof TABS)[number]>("PENDING");
  const { data } = useQuery({ queryKey: ["payouts", tab], queryFn: () => api<Payout[]>(`/settlement/payouts?status=${tab}`), refetchInterval: 20_000 });
  const [acting, setActing] = useState<{ payout: Payout; outcome: "SETTLED" | "FAILED" } | null>(null);
  const [reference, setReference] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const total = (data ?? []).reduce((a, p) => a + p.amount, 0);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!acting) return;
    setBusy(true);
    try {
      await post(`/settlement/payouts/${acting.payout.id}`, { outcome: acting.outcome, bankReference: reference.trim() || undefined, note: note.trim() || undefined });
      toast(acting.outcome === "SETTLED" ? "Payment confirmed." : "Marked as failed.");
      setActing(null);
      setReference("");
      setNote("");
      await qc.invalidateQueries();
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHead label="Settlement" title="What the bank owes dealers, and claims to collect.">
        <div className="row gap-8">
          {TABS.map((t) => (
            <button key={t} className={`btn small ${tab === t ? "" : "ghost"}`} onClick={() => setTab(t)}>
              {words(t)}
            </button>
          ))}
        </div>
        <button className="btn ghost" onClick={() => download(`/settlement/payouts.csv?status=${tab}`, `skyscore-payouts-${tab.toLowerCase()}.csv`).catch((x) => toast(errorText(x), true))}>
          Export CSV
        </button>
      </PageHead>
      {!data ? (
        <Loading />
      ) : !data.length ? (
        <Empty>{tab === "PENDING" ? "Nothing waiting. Every redeemed voucher has been paid." : "None."}</Empty>
      ) : (
        <>
          <p className="pad-lg label" style={{ paddingBottom: 0 }}>
            {data.length} instructions · {naira(total)}
          </p>
          <div className="scroll-x">
            <table className="table">
              <thead>
                <tr>
                  <th>Raised</th>
                  <th>Pay to</th>
                  <th>Bank account</th>
                  <th>For</th>
                  <th className="r">Amount</th>
                  <th>{tab === "SETTLED" ? "Reference" : ""}</th>
                </tr>
              </thead>
              <tbody>
                {data.map((p) => (
                  <tr key={p.id}>
                    <td className="label faint">{date(p.created_at)}</td>
                    <td>
                      <div style={{ fontWeight: 500 }}>{p.kind === "DEALER_PAYOUT" ? (p.beneficiary_name ?? p.dealer_name) : p.beneficiary_name}</div>
                      <div className="label faint">{p.kind === "DEALER_PAYOUT" ? "Agro-dealer" : "Insurance claim"} · {p.id}</div>
                    </td>
                    <td style={{ fontSize: 13 }}>{p.account_no ? `${p.bank_name ?? ""} ${p.account_no}` : p.kind === "DEALER_PAYOUT" ? <span className="err">bank details missing</span> : "—"}</td>
                    <td style={{ fontSize: 13 }}>
                      {p.voucher_code && <span className="mono">{p.voucher_code} </span>}
                      {p.loan_id && <Link to={`/console/loans/${p.loan_id}`}>loan →</Link>}
                      {p.note && <div className="label faint">{p.note}</div>}
                    </td>
                    <td className="r num">{naira(p.amount)}</td>
                    <td>
                      {tab !== "SETTLED" ? (
                        <span className="row gap-8" style={{ justifyContent: "flex-end" }}>
                          <button className="btn small lime" onClick={() => setActing({ payout: p, outcome: "SETTLED" })}>
                            Paid
                          </button>
                          {tab === "PENDING" && (
                            <button className="btn small ghost" onClick={() => setActing({ payout: p, outcome: "FAILED" })}>
                              Failed
                            </button>
                          )}
                        </span>
                      ) : (
                        <span style={{ fontSize: 13 }}>
                          {p.bank_reference ?? "—"}
                          <div className="label faint">
                            {p.settled_by_name ?? ""} · {date(p.settled_at)}
                          </div>
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}

      {acting && (
        <Modal title={acting.outcome === "SETTLED" ? "Confirm the payment" : "Record a failed payment"} onClose={() => setActing(null)}>
          <form className="stack gap-12" onSubmit={submit}>
            <p className="muted">
              {naira(acting.payout.amount)} to {acting.payout.beneficiary_name ?? acting.payout.dealer_name}. {acting.outcome === "SETTLED" ? "Enter the reference from the bank's payment system." : "Say why, so it can be retried."}
            </p>
            {acting.outcome === "SETTLED" && (
              <label className="field">
                <span className="label">Bank reference</span>
                <input className="input" value={reference} onChange={(e) => setReference(e.target.value)} required minLength={3} autoFocus />
              </label>
            )}
            <label className="field">
              <span className="label">Note {acting.outcome === "SETTLED" ? "(optional)" : ""}</span>
              <input className="input" value={note} onChange={(e) => setNote(e.target.value)} required={acting.outcome === "FAILED"} />
            </label>
            <button className={`btn ${acting.outcome === "SETTLED" ? "lime" : "danger"}`} disabled={busy}>
              {acting.outcome === "SETTLED" ? "Confirm paid" : "Mark failed"} <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
