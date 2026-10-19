// Bank console: the signed-in user, agro-dealers, portfolio, alerts, SMS log, activity and the credit policy.
import { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "../auth.ts";
import { all, businessDate, json, logEvent, now, one, run } from "../db.ts";
import { getPolicy, resetPolicy, savePolicyPatch } from "../policy.ts";
import { portfolioMap, portfolioSummary, returningFarmers } from "../portfolio.ts";
import { smsFor } from "../providers/sms.ts";
import { DealerCreateSchema, DealerPatchSchema, PolicyPatchSchema } from "../schemas.ts";
import { passwordChanged } from "../staff.ts";
import { ApiError, body, id, notFound } from "../util.ts";
import { dealerDto, dealerDtos, voucherDtos, type DealerRow, type VoucherRow } from "../views.ts";

/* ── Me ────────────────────────────────────────────────────────────────── */

export const meRoutes = new Hono<AppEnv>();
meRoutes.use("*", requireAuth());
meRoutes.get("/", async (c) => {
  const user = c.get("user");
  const dealer = user.dealerId ? await one<DealerRow>("SELECT * FROM dealers WHERE id = ?", user.dealerId) : undefined;
  return c.json({ user, dealer: dealer ? await dealerDto(dealer) : null, businessDate: businessDate() });
});
/** Called after the user replaced their one-time password with Supabase Auth. */
meRoutes.post("/password-changed", async (c) => {
  await passwordChanged(c.get("user").id);
  return c.json({ ok: true });
});

/* ── Agro-dealers ──────────────────────────────────────────────────────── */

export const dealerRoutes = new Hono<AppEnv>();
dealerRoutes.use("*", requireAuth("agent", "officer", "dealer"));
dealerRoutes.get("/", requireRole("agent", "officer"), async (c) => c.json(await dealerDtos(await all<DealerRow>("SELECT * FROM dealers ORDER BY active DESC, state, name"))));
dealerRoutes.get("/:id", async (c) => {
  const user = c.get("user");
  const dealerId = c.req.param("id");
  if (user.role === "dealer" && user.dealerId !== dealerId) throw new ApiError(403, "You can only see your own shop.");
  const d = await one<DealerRow>("SELECT * FROM dealers WHERE id = ?", dealerId);
  if (!d) throw notFound("Agro-dealer");
  const vouchers = await all<VoucherRow>("SELECT * FROM vouchers WHERE dealer_id = ? ORDER BY redeemed_at DESC LIMIT 200", dealerId);
  const payouts = await all("SELECT id, amount, status, bank_reference, voucher_code, created_at, settled_at FROM payouts WHERE dealer_id = ? ORDER BY created_at DESC LIMIT 200", dealerId);
  return c.json({ ...(await dealerDto(d)), vouchers: await voucherDtos(vouchers), payouts });
});

dealerRoutes.post("/", requireRole("officer"), async (c) => {
  const b = await body(c, DealerCreateSchema);
  const did = id("dlr");
  await run(
    "INSERT INTO dealers(id, name, owner, phone, address, state, lng, lat, bank_name, account_no, account_name, active, created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)",
    did,
    b.name,
    b.owner ?? null,
    b.phone ?? null,
    b.address ?? null,
    b.state ?? null,
    b.lng ?? null,
    b.lat ?? null,
    b.bankName ?? null,
    b.accountNo ?? null,
    b.accountName ?? null,
    true,
    now(),
  );
  await logEvent("dealer", did, "REGISTERED", `${b.name} registered as an agro-dealer.`, c.get("user").id);
  return c.json(await dealerDto((await one<DealerRow>("SELECT * FROM dealers WHERE id = ?", did))!), 201);
});

dealerRoutes.patch("/:id", requireRole("officer"), async (c) => {
  const b = await body(c, DealerPatchSchema);
  const d = await one<DealerRow>("SELECT * FROM dealers WHERE id = ?", c.req.param("id"));
  if (!d) throw notFound("Agro-dealer");
  const pick = <T>(v: T | undefined, old: T) => (v === undefined ? old : v);
  await run(
    "UPDATE dealers SET name = ?, owner = ?, phone = ?, address = ?, state = ?, lng = ?, lat = ?, bank_name = ?, account_no = ?, account_name = ?, active = ? WHERE id = ?",
    pick(b.name, d.name),
    pick(b.owner, d.owner),
    pick(b.phone, d.phone),
    pick(b.address, d.address),
    pick(b.state, d.state),
    pick(b.lng, d.lng),
    pick(b.lat, d.lat),
    pick(b.bankName, d.bank_name),
    pick(b.accountNo, d.account_no),
    pick(b.accountName, d.account_name),
    pick(b.active, d.active),
    d.id,
  );
  await logEvent("dealer", d.id, "UPDATED", `${d.name}: ${Object.keys(b).join(", ")} changed.`, c.get("user").id);
  return c.json(await dealerDto((await one<DealerRow>("SELECT * FROM dealers WHERE id = ?", d.id))!));
});

/* ── Portfolio, alerts, SMS log, activity ──────────────────────────────── */

export const portfolioRoutes = new Hono<AppEnv>();
portfolioRoutes.use("*", requireAuth("agent", "officer"));
portfolioRoutes.get("/summary", async (c) => c.json(await portfolioSummary()));
portfolioRoutes.get("/map", async (c) => c.json(await portfolioMap()));
/** Farmers whose last loan has closed: who can borrow again next season, and at what limit. */
portfolioRoutes.get("/returning", async (c) => c.json(await returningFarmers()));

export const alertRoutes = new Hono<AppEnv>();
alertRoutes.use("*", requireAuth("agent", "officer"));
alertRoutes.get("/", async (c) => {
  const status = c.req.query("status");
  const filter = status && /^[A-Z]+$/.test(status);
  const rows = await all<Record<string, unknown>>(
    `SELECT a.*, f.name AS farm_name, f.lng, f.lat, fr.id AS farmer_id, (fr.first_name || ' ' || fr.last_name) AS farmer_name, fr.phone AS farmer_phone, p.full_name AS ack_by_name
     FROM alerts a LEFT JOIN farms f ON f.id = a.farm_id LEFT JOIN farmers fr ON fr.id = f.farmer_id LEFT JOIN profiles p ON p.id = a.ack_by
     ${filter ? "WHERE a.status = ?" : ""} ORDER BY a.created_at DESC LIMIT 300`,
    ...(filter ? [status] : []),
  );
  return c.json(
    rows.map((r) => ({
      id: r.id,
      loanId: r.loan_id,
      farmId: r.farm_id,
      type: r.type,
      severity: r.severity,
      title: r.title,
      detail: r.detail,
      status: r.status,
      createdAt: r.created_at,
      ackBy: r.ack_by_name ?? null,
      ackAt: r.ack_at,
      farmName: r.farm_name,
      farmerId: r.farmer_id ?? null,
      farmerName: r.farmer_name,
      farmerPhone: r.farmer_phone,
      lng: r.lng,
      lat: r.lat,
    })),
  );
});
alertRoutes.post("/:id/ack", async (c) => {
  const user = c.get("user");
  const note = (await c.req.json().catch(() => ({}))) as { note?: string };
  const r = await run("UPDATE alerts SET status = 'ACKNOWLEDGED', ack_by = ?, ack_at = ? WHERE id = ? AND status = 'OPEN'", user.id, now(), c.req.param("id"));
  if (!r.changes) throw notFound("Open alert");
  const a = await one<{ loan_id: string | null; title: string }>("SELECT loan_id, title FROM alerts WHERE id = ?", c.req.param("id"));
  if (a?.loan_id) await logEvent("loan", a.loan_id, "ALERT_ACK", `${user.name} acknowledged "${a.title}"${note.note ? `: ${String(note.note).slice(0, 200)}` : ""}.`, user.id);
  return c.json({ ok: true });
});

export const smsRoutes = new Hono<AppEnv>();
smsRoutes.use("*", requireAuth("agent", "officer"));
smsRoutes.get("/", async (c) => {
  const phone = c.req.query("phone")?.replace(/[^\d]/g, "");
  const limit = Math.min(Number(c.req.query("limit")) || 100, 500);
  return c.json(await smsFor(phone || undefined, limit));
});

export const eventRoutes = new Hono<AppEnv>();
eventRoutes.use("*", requireAuth("agent", "officer"));
eventRoutes.get("/", async (c) => {
  const q = c.req.query();
  const limit = Math.min(Number(q.limit) || 80, 500);
  const where: string[] = ["TRUE"];
  const params: unknown[] = [];
  if (q.entity && /^[a-z]+$/.test(q.entity)) {
    where.push("e.entity = ?");
    params.push(q.entity);
  }
  if (q.entityId) {
    where.push("e.entity_id = ?");
    params.push(q.entityId);
  }
  const rows = await all<{ id: number; entity: string; entity_id: string; type: string; message: string; actor_name: string | null; data: unknown; created_at: string }>(
    `SELECT e.*, p.full_name AS actor_name FROM events e LEFT JOIN profiles p ON p.id = e.actor WHERE ${where.join(" AND ")} ORDER BY e.id DESC LIMIT ?`,
    ...params,
    limit,
  );
  return c.json(
    rows.map((r) => ({
      id: r.id,
      entity: r.entity,
      entityId: r.entity_id,
      type: r.type,
      message: r.message,
      actor: r.actor_name ?? "SkyScore",
      data: json(r.data),
      createdAt: r.created_at,
    })),
  );
});

/* ── Credit policy ─────────────────────────────────────────────────────── */

export const policyRoutes = new Hono<AppEnv>();
policyRoutes.use("*", requireAuth());
policyRoutes.get("/", (c) => c.json(getPolicy()));
policyRoutes.get("/versions", requireRole("officer"), async (c) =>
  c.json(
    await all(
      "SELECT v.version, v.note, v.created_at, p.full_name AS changed_by FROM policy_versions v LEFT JOIN profiles p ON p.id = v.changed_by ORDER BY v.version DESC LIMIT 100",
    ),
  ),
);
policyRoutes.patch("/", requireRole("officer"), async (c) => {
  const patch = await body(c, PolicyPatchSchema);
  return c.json(await savePolicyPatch(patch, c.get("user").id));
});
policyRoutes.post("/reset", requireRole("officer"), async (c) => c.json(await resetPolicy(c.get("user").id)));
