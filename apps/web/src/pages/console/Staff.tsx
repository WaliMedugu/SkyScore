// Staff accounts (administrators only): create accounts with a one-time password, change roles, deactivate.
import { useState, type FormEvent } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, errorText, patch, post } from "../../lib/api";
import { date } from "../../lib/format";
import { ROLE_LABEL, useSession } from "../../lib/session";
import type { Dealer, StaffMember } from "../../lib/types";
import { Loading, Modal, Pill, useToast } from "../../components/chrome";
import { PageHead } from "./Layout";

const ROLES: StaffMember["role"][] = ["agent", "officer", "dealer", "admin"];
const EMPTY = { email: "", fullName: "", role: "agent" as StaffMember["role"], phone: "", title: "", dealerId: "" };

export function Staff() {
  const qc = useQueryClient();
  const toast = useToast();
  const { user } = useSession();
  const { data: staff } = useQuery({ queryKey: ["staff"], queryFn: () => api<StaffMember[]>("/staff") });
  const { data: dealers = [] } = useQuery({ queryKey: ["dealers"], queryFn: () => api<Dealer[]>("/dealers") });
  const [adding, setAdding] = useState(false);
  const [form, setForm] = useState(EMPTY);
  const [issued, setIssued] = useState<{ name: string; email: string; password: string } | null>(null);
  const [busy, setBusy] = useState(false);
  if (!staff) return <Loading />;

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await post<{ staff: StaffMember; temporaryPassword: string }>("/staff", {
        email: form.email.trim(),
        fullName: form.fullName.trim(),
        role: form.role,
        phone: form.phone.trim() || undefined,
        title: form.title.trim() || undefined,
        dealerId: form.role === "dealer" ? form.dealerId : undefined,
      });
      setAdding(false);
      setForm(EMPTY);
      setIssued({ name: r.staff.name, email: r.staff.email, password: r.temporaryPassword });
      await qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  const update = async (s: StaffMember, change: Partial<{ role: StaffMember["role"]; active: boolean }>) => {
    try {
      await patch(`/staff/${s.id}`, change);
      toast(`${s.name} updated.`);
      await qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (x) {
      toast(errorText(x), true);
    }
  };

  const reset = async (s: StaffMember) => {
    try {
      const r = await post<{ staff: StaffMember; temporaryPassword: string }>(`/staff/${s.id}/reset-password`);
      setIssued({ name: s.name, email: s.email, password: r.temporaryPassword });
      await qc.invalidateQueries({ queryKey: ["staff"] });
    } catch (x) {
      toast(errorText(x), true);
    }
  };

  return (
    <div>
      <PageHead label="Staff" title="Who can use SkyScore, and as what.">
        <button className="btn lime" onClick={() => setAdding(true)}>
          Add a staff member <span className="arrow">→</span>
        </button>
      </PageHead>
      <div className="scroll-x">
        <table className="table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Email</th>
              <th>Role</th>
              <th>Status</th>
              <th>Since</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {staff.map((s) => (
              <tr key={s.id} style={{ opacity: s.active ? 1 : 0.5 }}>
                <td>
                  <div style={{ fontWeight: 500 }}>{s.name}</div>
                  <div className="label faint">{s.title ?? (s.dealerName ? `Agro-dealer · ${s.dealerName}` : "")}</div>
                </td>
                <td className="mono" style={{ fontSize: 13 }}>
                  {s.email}
                </td>
                <td>
                  <select className="select" value={s.role} disabled={s.id === user?.id || s.role === "dealer"} onChange={(e) => update(s, { role: e.target.value as StaffMember["role"] })} aria-label={`Role of ${s.name}`} style={{ width: "auto" }}>
                    {ROLES.filter((r) => r !== "dealer" || s.role === "dealer").map((r) => (
                      <option key={r} value={r}>
                        {ROLE_LABEL[r]}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  {s.active ? (
                    <Pill status="HEALTHY" label={s.mustChangePassword ? "active · first sign-in pending" : "active"} />
                  ) : (
                    <Pill status="DECLINED" label="deactivated" />
                  )}
                </td>
                <td className="label faint">{date(s.createdAt)}</td>
                <td className="r">
                  {s.id !== user?.id && (
                    <span className="row gap-8" style={{ justifyContent: "flex-end" }}>
                      {s.active && (
                        <button className="btn ghost small" onClick={() => reset(s)}>
                          New password
                        </button>
                      )}
                      <button className="btn ghost small" onClick={() => update(s, { active: !s.active })}>
                        {s.active ? "Deactivate" : "Reactivate"}
                      </button>
                    </span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {adding && (
        <Modal title="Add a staff member" onClose={() => setAdding(false)}>
          <form className="stack gap-12" onSubmit={create}>
            <label className="field">
              <span className="label">Full name</span>
              <input className="input" value={form.fullName} onChange={(e) => setForm({ ...form, fullName: e.target.value })} required minLength={3} />
            </label>
            <label className="field">
              <span className="label">Email</span>
              <input className="input" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} required />
            </label>
            <label className="field">
              <span className="label">Role</span>
              <select className="select" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as StaffMember["role"] })}>
                {ROLES.map((r) => (
                  <option key={r} value={r}>
                    {ROLE_LABEL[r]}
                  </option>
                ))}
              </select>
            </label>
            {form.role === "dealer" && (
              <label className="field">
                <span className="label">Agro-dealer</span>
                <select className="select" value={form.dealerId} onChange={(e) => setForm({ ...form, dealerId: e.target.value })} required>
                  <option value="">Choose the shop…</option>
                  {dealers
                    .filter((d) => d.active)
                    .map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            <label className="field">
              <span className="label">Job title (optional)</span>
              <input className="input" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="e.g. Field agent, Zaria" />
            </label>
            <label className="field">
              <span className="label">Phone (optional)</span>
              <input className="input" value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} inputMode="tel" />
            </label>
            <button className="btn lime" disabled={busy}>
              Create account <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}

      {issued && (
        <Modal title="One-time password" onClose={() => setIssued(null)}>
          <div className="stack gap-16">
            <p>
              Give {issued.name} this password in person or over a secure channel. It works once: they choose their own password when they first sign in with <span className="mono">{issued.email}</span>.
            </p>
            <code className="input big mono" style={{ textAlign: "center", letterSpacing: "0.08em", userSelect: "all" }}>
              {issued.password}
            </code>
            <p className="faint" style={{ fontSize: 13 }}>
              SkyScore doesn't store it and can't show it again. If it's lost, issue a new one.
            </p>
            <button
              className="btn"
              onClick={() => {
                void navigator.clipboard?.writeText(issued.password);
                toast("Copied.");
              }}
            >
              Copy
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
