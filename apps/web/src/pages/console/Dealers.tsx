import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText, patch, post } from "../../lib/api";
import { date, naira } from "../../lib/format";
import { useSession } from "../../lib/session";
import type { Dealer } from "../../lib/types";
import { Loading, Modal, Pill, useToast } from "../../components/chrome";
import { MapView } from "../../components/MapView";
import { PageHead } from "./Layout";

type Form = { name: string; owner: string; phone: string; address: string; state: string; bankName: string; accountNo: string; accountName: string };
const EMPTY: Form = { name: "", owner: "", phone: "", address: "", state: "", bankName: "", accountNo: "", accountName: "" };

export function Dealers() {
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useSession();
  const officer = user?.role === "officer" || user?.role === "admin";
  const { data: dealers } = useQuery({ queryKey: ["dealers"], queryFn: () => api<Dealer[]>("/dealers") });
  const [sel, setSel] = useState<string | null>(null);
  const [editing, setEditing] = useState<Dealer | "new" | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [busy, setBusy] = useState(false);
  const { data: detail } = useQuery({ queryKey: ["dealer", sel], queryFn: () => api<Dealer>(`/dealers/${sel}`), enabled: !!sel });
  if (!dealers) return <Loading />;
  const total = dealers.reduce((a, d) => a + d.valueRedeemed, 0);
  const pending = dealers.reduce((a, d) => a + d.payoutsPending, 0);

  const open = (d: Dealer | "new") => {
    setEditing(d);
    setForm(
      d === "new"
        ? EMPTY
        : { name: d.name, owner: d.owner ?? "", phone: d.phone ?? "", address: d.address ?? "", state: d.state ?? "", bankName: d.bankName ?? "", accountNo: d.accountNo ?? "", accountName: d.accountName ?? "" },
    );
  };

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = Object.fromEntries(Object.entries(form).filter(([, v]) => v.trim() !== "").map(([k, v]) => [k, v.trim()]));
    try {
      if (editing === "new") await post("/dealers", body);
      else if (editing) await patch(`/dealers/${editing.id}`, body);
      toast(editing === "new" ? "Agro-dealer registered." : "Agro-dealer updated.");
      setEditing(null);
      await qc.invalidateQueries();
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  const toggle = async (d: Dealer) => {
    try {
      await patch(`/dealers/${d.id}`, { active: !d.active });
      await qc.invalidateQueries();
    } catch (x) {
      toast(errorText(x), true);
    }
  };

  const field = (k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <div>
      <PageHead label="Agro-dealers" title="Inputs handed over, dealers paid by the bank.">
        <span className="label">
          {naira(total)} redeemed · {naira(pending)} awaiting payment
        </span>
        {officer && (
          <button className="btn lime" onClick={() => open("new")}>
            Register a dealer <span className="arrow">→</span>
          </button>
        )}
      </PageHead>
      <section className="ruled" style={{ gridTemplateColumns: "minmax(0,1.3fr) minmax(0,1fr)" }}>
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th>Dealer</th>
                <th>Where</th>
                <th>Bank account</th>
                <th className="r">Vouchers</th>
                <th className="r">Redeemed</th>
                <th className="r">Awaiting payment</th>
              </tr>
            </thead>
            <tbody>
              {dealers.map((d) => (
                <tr key={d.id} className="click" onClick={() => setSel(d.id)} style={{ ...(sel === d.id ? { background: "var(--bg-3)" } : {}), opacity: d.active ? 1 : 0.5 }}>
                  <td>
                    <div style={{ fontWeight: 500 }}>
                      {d.name} {!d.active && <Pill status="DECLINED" label="inactive" />}
                    </div>
                    <div className="label faint">{d.owner}</div>
                  </td>
                  <td style={{ fontSize: 13 }}>{[d.address, d.state].filter(Boolean).join(", ") || "—"}</td>
                  <td style={{ fontSize: 13 }}>{d.accountNoMasked ? `${d.bankName ?? ""} ${d.accountNoMasked}` : <span className="err">missing</span>}</td>
                  <td className="r num">{d.vouchersRedeemed}</td>
                  <td className="r num">{naira(d.valueRedeemed)}</td>
                  <td className="r num">{naira(d.payoutsPending)}</td>
                </tr>
              ))}
              {!dealers.length && (
                <tr>
                  <td colSpan={6} className="muted">
                    No agro-dealers registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div style={{ position: "relative", minHeight: 360 }}>
          <MapView points={dealers.filter((d) => d.lat && d.lng).map((d) => ({ id: d.id, lat: d.lat!, lng: d.lng!, label: d.name, color: d.id === sel ? "#BED600" : "#0082BB" }))} center={[10.2, 7.6]} zoom={7} />
        </div>
      </section>
      {detail && (
        <section className="ruled">
          <div className="pad-lg stack gap-12">
            <div className="row between wrap gap-12">
              <span className="label sq">
                {detail.name} · {detail.bankName ?? "bank not set"} {detail.accountNo ?? ""} {detail.accountName ? `(${detail.accountName})` : ""}
              </span>
              {officer && (
                <span className="row gap-8">
                  <button className="btn ghost small" onClick={() => open(detail)}>
                    Edit details
                  </button>
                  <button className="btn ghost small" onClick={() => toggle(detail)}>
                    {detail.active ? "Deactivate" : "Reactivate"}
                  </button>
                </span>
              )}
            </div>
            <div className="scroll-x">
              <table className="table">
                <thead>
                  <tr>
                    <th>Redeemed</th>
                    <th>Voucher</th>
                    <th>Farmer</th>
                    <th>Items</th>
                    <th className="r">Amount</th>
                    <th>Bank payment</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.vouchers ?? []).map((v) => {
                    const p = detail.payouts?.find((x) => x.voucher_code === v.code);
                    return (
                      <tr key={v.code}>
                        <td className="label faint">{date(v.redeemedAt)}</td>
                        <td className="mono">
                          {v.code} <Pill status={v.status} label={`T${v.tranche}`} />
                        </td>
                        <td>{v.farmerName}</td>
                        <td style={{ fontSize: 13 }}>{v.items.map((i) => `${i.qty} × ${i.name}`).join(", ")}</td>
                        <td className="r num">{naira(v.amount)}</td>
                        <td style={{ fontSize: 13 }}>{p ? (p.status === "SETTLED" ? `paid · ${p.bank_reference}` : p.status.toLowerCase()) : "—"}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </section>
      )}
      {editing && (
        <Modal title={editing === "new" ? "Register an agro-dealer" : `Edit ${editing.name}`} onClose={() => setEditing(null)}>
          <form className="stack gap-12" onSubmit={save}>
            {field("name", "Shop name", { required: true, minLength: 2 })}
            {field("owner", "Owner")}
            {field("phone", "Phone", { inputMode: "tel" })}
            {field("address", "Address")}
            {field("state", "State")}
            <span className="label sq" style={{ marginTop: 8 }}>
              Where the bank pays them
            </span>
            {field("bankName", "Bank")}
            {field("accountNo", "Account number (NUBAN)", { inputMode: "numeric", pattern: "\\d{10}" })}
            {field("accountName", "Account name")}
            <button className="btn lime" disabled={busy || form.name.trim().length < 2}>
              Save <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
