// Land evidence for one field: the document that shows the member may farm it, the collective's attestation and
// the boundary witness. A field agent records it; a loan officer who didn't record it checks it.
import { useState, type FormEvent } from "react";
import { useQuery } from "@tanstack/react-query";
import { api, errorText, post } from "../../lib/api";
import { date } from "../../lib/format";
import { useSession } from "../../lib/session";
import type { CollectiveDetail, Farm, Tenure } from "../../lib/types";
import { Modal, Pill, useToast } from "../../components/chrome";

export const TENURE: Record<Tenure, { label: string; issuer: string; numbered?: boolean }> = {
  CERTIFICATE_OF_OCCUPANCY: { label: "Certificate of Occupancy (statutory right, from the state)", issuer: "e.g. Kaduna State Government (KADGIS)", numbered: true },
  CUSTOMARY_RIGHT: { label: "Customary right of occupancy (from the local government)", issuer: "e.g. Kachia Local Government", numbered: true },
  ALLOCATION_LETTER: { label: "Allocation letter from the village or district head", issuer: "e.g. Village Head of Kurmin Musa" },
  FAMILY_LAND: { label: "Family land, with the family head's letter", issuer: "e.g. Malam Sani, head of the Bawa family" },
  LEASE: { label: "Lease or rent agreement with the landholder", issuer: "The landholder who let the field" },
  COLLECTIVE_LAND: { label: "The collective's own land, allocated to the member", issuer: "The collective" },
};

/** The tenure the farmer declared when the field was mapped, as the likeliest document. */
const FROM_DECLARED: Record<string, Tenure> = { family: "FAMILY_LAND", leased: "LEASE", rented: "LEASE", allocated: "ALLOCATION_LETTER", owned: "CUSTOMARY_RIGHT" };
const same = (a: string, b: string) => a.trim().toLowerCase().replace(/\s+/g, " ") === b.trim().toLowerCase().replace(/\s+/g, " ");

export function LandForm({ farm, farmerName, collectiveId, onDone, onClose }: { farm: Farm; farmerName: string; collectiveId: string; onDone: () => void; onClose: () => void }) {
  const toast = useToast();
  const { data: collective } = useQuery({ queryKey: ["collective", collectiveId], queryFn: () => api<CollectiveDetail>(`/collectives/${collectiveId}`) });
  const [f, setF] = useState({
    tenure: (FROM_DECLARED[farm.tenure ?? ""] ?? "ALLOCATION_LETTER") as Tenure,
    documentRef: "",
    issuedBy: "",
    issuedOn: "",
    validUntil: "",
    holderName: farmerName,
    holderRelation: "",
    holderConsent: false,
    attestedBy: "",
    boundaryWitness: "",
  });
  const [busy, setBusy] = useState(false);
  const executives = [collective?.chairName, collective?.secretaryName].filter((x): x is string => !!x);
  const someoneElse = f.holderName.trim().length > 1 && !same(f.holderName, farmerName);
  const t = TENURE[f.tenure];
  const set = <K extends keyof typeof f>(k: K, v: (typeof f)[K]) => setF((x) => ({ ...x, [k]: v }));

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      await post(`/farms/${farm.id}/land`, {
        tenure: f.tenure,
        documentRef: f.documentRef.trim() || undefined,
        issuedBy: f.issuedBy.trim(),
        issuedOn: f.issuedOn || undefined,
        validUntil: f.validUntil || undefined,
        holderName: f.holderName.trim(),
        holderRelation: someoneElse ? f.holderRelation.trim() || undefined : undefined,
        holderConsent: someoneElse ? f.holderConsent : undefined,
        attestedBy: f.attestedBy,
        boundaryWitness: f.boundaryWitness.trim(),
      });
      toast("Land evidence recorded. A loan officer checks it next.");
      onDone();
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title={`Land evidence · ${farm.name}`} onClose={onClose}>
      <form className="stack gap-12" onSubmit={save} style={{ maxHeight: "70vh", overflowY: "auto", paddingRight: 4 }}>
        <p className="muted" style={{ margin: 0, fontSize: 14 }}>
          Record what you saw in the field: the document that shows {farmerName} may farm this land, who in the collective vouches for it, and who walked the boundary with you.
        </p>
        <label className="field">
          <span className="label">Document</span>
          <select className="select" value={f.tenure} onChange={(e) => set("tenure", e.target.value as Tenure)}>
            {(Object.keys(TENURE) as Tenure[]).map((k) => (
              <option key={k} value={k}>
                {TENURE[k].label}
              </option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <label className="field">
            <span className="label">{t.numbered ? "Number on the document" : "Reference (if any)"}</span>
            <input className="input" value={f.documentRef} onChange={(e) => set("documentRef", e.target.value)} required={!!t.numbered} />
          </label>
          <label className="field">
            <span className="label">Issued or allocated by</span>
            <input className="input" value={f.issuedBy} onChange={(e) => set("issuedBy", e.target.value)} placeholder={t.issuer} required minLength={2} />
          </label>
          <label className="field">
            <span className="label">Dated</span>
            <input className="input" type="date" value={f.issuedOn} onChange={(e) => set("issuedOn", e.target.value)} />
          </label>
          {f.tenure === "LEASE" && (
            <label className="field">
              <span className="label">Lease ends</span>
              <input className="input" type="date" value={f.validUntil} onChange={(e) => set("validUntil", e.target.value)} required />
            </label>
          )}
        </div>
        <label className="field">
          <span className="label">Name on the document</span>
          <input className="input" value={f.holderName} onChange={(e) => set("holderName", e.target.value)} required minLength={2} />
        </label>
        {someoneElse && (
          <div className="stack gap-8 fogbg pad">
            <label className="field">
              <span className="label">
                Who {f.holderName.trim()} is to {farmerName.split(" ")[0]}
              </span>
              <input className="input" value={f.holderRelation} onChange={(e) => set("holderRelation", e.target.value)} placeholder="e.g. husband, father, landlord" required />
            </label>
            <label className="check">
              <input type="checkbox" checked={f.holderConsent} onChange={(e) => set("holderConsent", e.target.checked)} />
              <span>
                {f.holderName.trim()} has agreed in writing that {farmerName.split(" ")[0]} may farm this field with the loan.
              </span>
            </label>
          </div>
        )}
        <label className="field">
          <span className="label">Vouched for by ({collective?.name ?? "the collective"})</span>
          <select className="select" value={f.attestedBy} onChange={(e) => set("attestedBy", e.target.value)} required>
            <option value="">Choose the chair or secretary</option>
            {executives.map((x) => (
              <option key={x} value={x} disabled={same(x, farmerName)}>
                {x}
                {same(x, farmerName) ? " (can't vouch for their own field)" : ""}
              </option>
            ))}
          </select>
          {collective && !executives.length && <span className="err">Record the collective's chair or secretary first.</span>}
        </label>
        <label className="field">
          <span className="label">Boundary walked with</span>
          <input className="input" value={f.boundaryWitness} onChange={(e) => set("boundaryWitness", e.target.value)} placeholder="A neighbouring farmer or the village head" required minLength={2} />
        </label>
        <button className="btn lime" disabled={busy || !f.attestedBy || (someoneElse && !f.holderConsent)}>
          Record evidence <span className="arrow">→</span>
        </button>
      </form>
    </Modal>
  );
}

/** A field's land evidence, with the officer's check. */
export function LandPanel({ farm, farmerName, collectiveId, onChanged }: { farm: Farm; farmerName: string; collectiveId: string | null; onChanged: () => void }) {
  const toast = useToast();
  const { user } = useSession();
  const officer = user?.role === "officer" || user?.role === "admin";
  const [capturing, setCapturing] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const land = farm.land;

  const check = async (outcome: "VERIFIED" | "REJECTED") => {
    setBusy(true);
    try {
      await post(`/farms/${farm.id}/land/check`, { outcome, note: note.trim() || undefined });
      toast(outcome === "VERIFIED" ? "Land evidence verified." : "Land evidence sent back to the field agent.");
      setRejecting(false);
      setNote("");
      onChanged();
    } catch (x) {
      toast(errorText(x), true);
    } finally {
      setBusy(false);
    }
  };

  const capturedByMe = !!land && !!user && land.capturedBy === user.id;
  return (
    <div className="stack gap-8" style={{ fontSize: 13 }}>
      <div className="row gap-8 wrap">
        <span className="label faint">Land</span>
        {!land ? (
          <Pill status="PENDING" label="no evidence yet" />
        ) : (
          <Pill status={land.status} label={land.status === "SUBMITTED" ? "waiting for an officer" : land.status === "VERIFIED" ? "checked" : "rejected"} />
        )}
        {collectiveId && (!land || land.status === "REJECTED") && (
          <button className="btn ghost small" onClick={() => setCapturing(true)}>
            Record land evidence
          </button>
        )}
        {land?.status === "SUBMITTED" && officer && !capturedByMe && (
          <>
            <button className="btn small lime" disabled={busy} onClick={() => void check("VERIFIED")}>
              Verify
            </button>
            <button className="btn ghost small" disabled={busy} onClick={() => setRejecting(true)}>
              Reject
            </button>
          </>
        )}
        {land && land.status !== "REJECTED" && collectiveId && (
          <button className="btn ghost small" onClick={() => setCapturing(true)}>
            Replace
          </button>
        )}
      </div>
      {land ? (
        <span className="muted">
          {land.tenureLabel}
          {land.documentRef ? ` ${land.documentRef}` : ""} from {land.issuedBy}
          {land.issuedOn ? `, ${date(land.issuedOn)}` : ""}, in the name of {land.holderName}
          {land.holderRelation ? ` (${land.holderRelation}, consent given)` : ""}
          {land.validUntil ? `; lease to ${date(land.validUntil)}` : ""}. Vouched for by {land.attestedBy}; boundary walked with {land.boundaryWitness}.
          {land.status === "REJECTED" && land.note ? ` Rejected: ${land.note}` : ""}
          {land.status === "SUBMITTED" && capturedByMe ? " You recorded it, so another officer checks it." : ""}
        </span>
      ) : (
        <span className="muted">{collectiveId ? "Needed before any loan on this field opens." : "Add the farmer to their collective first: the collective vouches for who farms each field."}</span>
      )}
      {capturing && collectiveId && (
        <LandForm
          farm={farm}
          farmerName={farmerName}
          collectiveId={collectiveId}
          onClose={() => setCapturing(false)}
          onDone={() => {
            setCapturing(false);
            onChanged();
          }}
        />
      )}
      {rejecting && (
        <Modal title="Reject land evidence" onClose={() => setRejecting(false)}>
          <form
            className="stack gap-16"
            onSubmit={(e) => {
              e.preventDefault();
              void check("REJECTED");
            }}
          >
            <p className="muted">Say what is wrong, so the field agent can put it right.</p>
            <input className="input" value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. The letter names a different plot" aria-label="Reason" />
            <button className="btn danger" disabled={busy || note.trim().length < 3}>
              Reject <span className="arrow">→</span>
            </button>
          </form>
        </Modal>
      )}
    </div>
  );
}
