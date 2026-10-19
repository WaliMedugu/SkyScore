// Collectives: the cooperatives, farmers' associations and aggregator companies that borrow for their members.
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router";
import { api, errorText, patch, post } from "../../lib/api";
import { naira, nairaShort } from "../../lib/format";
import type { Collective, CollectiveKind, CollectiveRow } from "../../lib/types";
import { Loading, Modal, Pill, useToast } from "../../components/chrome";
import { PageHead } from "./Layout";

export const KIND_LABEL: Record<CollectiveKind, string> = {
  COOPERATIVE: "Cooperative society",
  ASSOCIATION: "Farmers' association",
  COMPANY: "Aggregator company",
};
export const STATUS_LABEL: Record<string, string> = { PENDING: "awaiting verification", VERIFIED: "verified", SUSPENDED: "suspended" };

/** Who registers each kind, and what its leaders are called. */
const KIND_HINT: Record<CollectiveKind, { registrar: string; regNo: string; chair: string; secretary: string }> = {
  COOPERATIVE: { registrar: "e.g. Kaduna State Department of Cooperatives", regNo: "e.g. KDS/COOP/1234", chair: "Chair", secretary: "Secretary" },
  ASSOCIATION: { registrar: "e.g. Corporate Affairs Commission (incorporated trustees)", regNo: "e.g. CAC/IT/123456", chair: "Chair", secretary: "Secretary" },
  COMPANY: { registrar: "Corporate Affairs Commission", regNo: "e.g. RC 1234567", chair: "Managing director", secretary: "Company secretary" },
};

type Form = Record<
  | "name"
  | "kind"
  | "state"
  | "lga"
  | "address"
  | "registrar"
  | "regNo"
  | "registeredOn"
  | "cvn"
  | "membersDeclared"
  | "chairName"
  | "chairPhone"
  | "secretaryName"
  | "secretaryPhone"
  | "bankName"
  | "accountNo"
  | "accountName"
  | "offtaker",
  string
>;

const fromCollective = (c?: Collective): Form => ({
  name: c?.name ?? "",
  kind: c?.kind ?? "COOPERATIVE",
  state: c?.state ?? "",
  lga: c?.lga ?? "",
  address: c?.address ?? "",
  registrar: c?.registrar ?? "",
  regNo: c?.regNo ?? "",
  registeredOn: c?.registeredOn ?? "",
  cvn: c?.cvn ?? "",
  membersDeclared: c?.membersDeclared ? String(c.membersDeclared) : "",
  chairName: c?.chairName ?? "",
  chairPhone: c?.chairPhone ?? "",
  secretaryName: c?.secretaryName ?? "",
  secretaryPhone: c?.secretaryPhone ?? "",
  bankName: c?.bankName ?? "",
  accountNo: c?.accountNo ?? "",
  accountName: c?.accountName ?? "",
  offtaker: c?.offtaker ?? "",
});

/** Register a collective, or edit one. Empty fields are left out (new) or cleared (edit). */
export function CollectiveForm({ collective, onDone, onClose }: { collective?: Collective; onDone: (id: string) => void; onClose: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState<Form>(fromCollective(collective));
  const [busy, setBusy] = useState(false);
  const kind = form.kind as CollectiveKind;
  const hint = KIND_HINT[kind];

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const value = (k: keyof Form) => {
      const v = form[k].trim();
      if (k === "membersDeclared") return v ? Number(v) : null;
      return v || null;
    };
    const keys = Object.keys(form) as (keyof Form)[];
    const body = Object.fromEntries(
      keys.filter((k) => (collective ? true : form[k].trim() !== "")).map((k) => [k, value(k)]),
    );
    try {
      if (collective) {
        await patch(`/collectives/${collective.id}`, body);
        toast(`${form.name.trim()} updated.`);
        onDone(collective.id);
      } else {
        const r = await post<Collective>("/collectives", body);
        toast(`${r.name} registered. An officer verifies its registration next.`);
        onDone(r.id);
      }
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  const input = (k: keyof Form, label: string, extra: Record<string, unknown> = {}) => (
    <label className="field">
      <span className="label">{label}</span>
      <input className="input" value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <Modal title={collective ? `Edit ${collective.name}` : "Register a collective"} onClose={onClose}>
      <form className="stack gap-12" onSubmit={save} style={{ maxHeight: "70vh", overflowY: "auto", paddingRight: 4 }}>
        {input("name", "Name", { required: true, minLength: 2 })}
        <label className="field">
          <span className="label">Kind</span>
          <select className="select" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
            {(Object.keys(KIND_LABEL) as CollectiveKind[]).map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          {input("state", "State", { required: true, minLength: 2 })}
          {input("lga", "Local government area")}
        </div>
        {input("address", "Address or meeting place")}

        <span className="label sq" style={{ marginTop: 8 }}>
          Registration (from the certificate)
        </span>
        {input("registrar", "Registered with", { placeholder: hint.registrar })}
        <div className="form-grid">
          {input("regNo", "Registration number", { placeholder: hint.regNo })}
          {input("registeredOn", "Registered on", { type: "date" })}
        </div>
        <div className="form-grid">
          {input("membersDeclared", kind === "COOPERATIVE" ? "Members on its register (10 or more)" : "Members on its register", { inputMode: "numeric", pattern: "\\d*" })}
          {input("cvn", "Cooperative Verification Number (if issued)")}
        </div>

        <span className="label sq" style={{ marginTop: 8 }}>
          Executives: they confirm which member farms which field
        </span>
        <div className="form-grid">
          {input("chairName", hint.chair)}
          {input("chairPhone", `${hint.chair}'s phone`, { inputMode: "tel" })}
          {input("secretaryName", hint.secretary)}
          {input("secretaryPhone", `${hint.secretary}'s phone`, { inputMode: "tel" })}
        </div>

        <span className="label sq" style={{ marginTop: 8 }}>
          The collective's bank account
        </span>
        <div className="form-grid">
          {input("bankName", "Bank")}
          {input("accountNo", "Account number (NUBAN)", { inputMode: "numeric", pattern: "\\d{10}" })}
        </div>
        {input("accountName", "Account name")}
        {input("offtaker", "Buyer of the members' harvest (if any)", { placeholder: "e.g. a processor or aggregator with a purchase agreement" })}

        <p className="faint" style={{ fontSize: 12 }}>
          {collective?.status === "VERIFIED"
            ? "Changing the name, kind or registration details sends the collective back for an officer to verify."
            : "Members can apply and be scored now; no loan opens until an officer has checked the registration certificate."}
        </p>
        <button className="btn lime" disabled={busy || form.name.trim().length < 2 || form.state.trim().length < 2}>
          {collective ? "Save" : "Register"} <span className="arrow">→</span>
        </button>
      </form>
    </Modal>
  );
}

export function Collectives() {
  const nav = useNavigate();
  const qc = useQueryClient();
  const { data: rows } = useQuery({ queryKey: ["collectives"], queryFn: () => api<CollectiveRow[]>("/collectives") });
  const [adding, setAdding] = useState(false);
  if (!rows) return <Loading />;
  const members = rows.reduce((a, c) => a + c.members, 0);
  const owed = rows.reduce((a, c) => a + c.exposure, 0);
  const arrears = rows.reduce((a, c) => a + c.arrears, 0);
  const late = rows.filter((c) => c.membersInArrears > 0).length;
  const verified = rows.filter((c) => c.status === "VERIFIED").length;

  return (
    <div>
      <PageHead label="Collectives" title="Farmers borrow together.">
        <button className="btn lime" onClick={() => setAdding(true)}>
          Register a collective <span className="arrow">→</span>
        </button>
      </PageHead>

      <section className="ruled cols-4">
        <div className="kpi block">
          <span className="v num">
            {verified}
            <small>/ {rows.length}</small>
          </span>
          <span className="label k">Collectives verified from their registration certificates</span>
        </div>
        <div className="kpi">
          <span className="v num">{members}</span>
          <span className="label k">Members registered with SkyScore</span>
        </div>
        <div className="kpi accent">
          <span className="v num">{nairaShort(owed)}</span>
          <span className="label k">Owed by members on open loans</span>
        </div>
        <div className={`kpi ${late ? "" : "fogbg"}`}>
          <span className="v num" style={late ? { color: "var(--stress)" } : undefined}>
            {nairaShort(arrears)}
          </span>
          <span className="label k">{late ? `In arrears in ${late} collective${late === 1 ? "" : "s"}: their members' new loans wait` : "In arrears: every collective is up to date"}</span>
        </div>
      </section>

      <section className="ruled">
        <div className="pad-lg fogbg" style={{ fontSize: 14, lineHeight: 1.6, maxWidth: 980 }}>
          No farmer borrows alone. A registered cooperative, farmers' association or aggregator company applies for its members and is the borrower of record. Its chair or
          secretary confirms which member farms which field, and if one member falls behind, every member's next loan waits until the collective clears it.
        </div>
      </section>

      <section className="ruled">
        <div className="scroll-x">
          <table className="table">
            <thead>
              <tr>
                <th>Collective</th>
                <th>Where</th>
                <th>Status</th>
                <th className="r">Members</th>
                <th className="r">Open loans</th>
                <th className="r">Owed</th>
                <th className="r">In arrears</th>
                <th className="r">Repaid</th>
                <th className="r">Land to check</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => (
                <tr key={c.id} className="click" onClick={() => nav(`/console/collectives/${c.id}`)}>
                  <td>
                    <div style={{ fontWeight: 500 }}>{c.name}</div>
                    <div className="label faint">
                      {c.kindLabel} · {c.regNo ?? "registration not recorded"}
                    </div>
                  </td>
                  <td style={{ fontSize: 13 }}>{[c.lga, c.state].filter(Boolean).join(", ") || "—"}</td>
                  <td>
                    <Pill status={c.status} label={STATUS_LABEL[c.status]} />
                  </td>
                  <td className="r num">
                    {c.members}
                    {c.membersDeclared ? <span className="faint"> / {c.membersDeclared}</span> : null}
                  </td>
                  <td className="r num">{c.openLoans}</td>
                  <td className="r num">{naira(c.exposure)}</td>
                  <td className="r num" style={c.membersInArrears ? { color: "var(--stress)" } : undefined}>
                    {c.membersInArrears ? `${naira(c.arrears)} · ${c.membersInArrears}` : "—"}
                  </td>
                  <td className="r num">{c.closedLoans ? `${c.repaidLoans} of ${c.closedLoans}` : "—"}</td>
                  <td className="r num">{c.landWaiting || "—"}</td>
                </tr>
              ))}
              {!rows.length && (
                <tr>
                  <td colSpan={9} className="muted">
                    No collectives registered yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {adding && (
        <CollectiveForm
          onClose={() => setAdding(false)}
          onDone={async (id) => {
            setAdding(false);
            await qc.invalidateQueries();
            nav(`/console/collectives/${id}`);
          }}
        />
      )}
    </div>
  );
}
