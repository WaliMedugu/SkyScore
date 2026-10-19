// End-to-end API tests on an in-memory Postgres, with real satellite data for three saved fields.
import { beforeAll, describe, expect, it } from "vitest";
import { dealer, fields, lastCode, pg, setToday, sms, staff, tokenFor } from "./harness.ts";

type App = { request: (path: string, init?: RequestInit) => Response | Promise<Response>; routes: { method: string; path: string }[] };
let app: App;
let admin: Awaited<ReturnType<typeof staff>>;
let officer: Awaited<ReturnType<typeof staff>>;
let agent: Awaited<ReturnType<typeof staff>>;
let dealerUser: Awaited<ReturnType<typeof staff>>;
let dealerId: string;
/** The verified cooperative the lending tests' farmers belong to. */
let coopId: string;
const CHAIR = "Hauwa Ndagi";
const CHAIR_PHONE = "08061112233";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
async function call(token: string | null, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await res.text();
  let data: Json = text;
  try {
    data = JSON.parse(text);
  } catch {
    /* not JSON */
  }
  return { status: res.status, data, text };
}

/** Server-sent events in a response body. */
function events(text: string): { event: string; data: Json }[] {
  return text
    .split("\n\n")
    .filter((b) => b.includes("event:"))
    .map((b) => ({ event: /^event: ?(.*)$/m.exec(b)![1], data: JSON.parse(/^data: ?(.*)$/m.exec(b)?.[1] ?? "null") }));
}

let regNo = 100;
/** A collective registered by the agent and verified by the officer (maker–checker). */
async function verifiedCollective(name: string, extra: Record<string, unknown> = {}) {
  const r = await call(agent.token, "POST", "/api/v1/collectives", {
    name,
    kind: "COOPERATIVE",
    registrar: "Niger State Department of Cooperatives",
    regNo: `NGS/COOP/${regNo++}`,
    registeredOn: "2023-03-14",
    membersDeclared: 42,
    state: "Niger",
    lga: "Gbako",
    chairName: CHAIR,
    chairPhone: CHAIR_PHONE,
    secretaryName: "Isah Kolo",
    secretaryPhone: "08061112234",
    ...extra,
  });
  expect(r.status, r.text).toBe(201);
  expect(r.data.status).toBe("PENDING");
  const v = await call(officer.token, "POST", `/api/v1/collectives/${r.data.id}/verify`, { note: "Registration certificate seen at the hub." });
  expect(v.status, v.text).toBe(200);
  expect(v.data.status).toBe("VERIFIED");
  return r.data.id as string;
}
async function newFarmer(body: Record<string, unknown>) {
  const r = await call(agent.token, "POST", "/api/v1/farmers", { consent: true, trained: true, collectiveId: coopId, ...body });
  expect(r.status, r.text).toBe(201);
  return r.data.farmer;
}
/** The village head's allocation letter, attested by the collective's chair. */
const landBody = (holderName: string) => ({ tenure: "ALLOCATION_LETTER", issuedBy: "Village Head of Lemu", issuedOn: "2019-05-02", holderName, attestedBy: CHAIR, boundaryWitness: "Musa Lemu, neighbour" });
async function verifiedLand(farmId: string, holderName: string) {
  const r = await call(agent.token, "POST", `/api/v1/farms/${farmId}/land`, landBody(holderName));
  expect(r.status, r.text).toBe(201);
  const v = await call(officer.token, "POST", `/api/v1/farms/${farmId}/land/check`, { outcome: "VERIFIED" });
  expect(v.status, v.text).toBe(200);
}
async function newField(farmerId: string, key: string, crop: string) {
  const r = await call(agent.token, "POST", "/api/v1/farms", { farmerId, polygon: fields[key].polygon, crop, mapMethod: "gps" });
  expect(r.status, r.text).toBe(201);
  return r.data.farm;
}
async function streamApplication(farmId: string, seasonYear: number) {
  const r = await call(agent.token, "POST", "/api/v1/applications/stream", { farmId, seasonYear });
  expect(r.status, r.text).toBe(200);
  const ev = events(r.text);
  return { ev, application: ev.find((e) => e.event === "application")?.data };
}

beforeAll(async () => {
  const { createApp } = await import("../src/app.ts");
  app = createApp() as unknown as App;
  dealerId = await dealer();
  admin = await staff("admin");
  officer = await staff("officer");
  agent = await staff("agent");
  dealerUser = await staff("dealer", { dealerId });
  coopId = await verifiedCollective("Gbako Rice Youth Cooperative");
});

describe("system", () => {
  it("is healthy and checks its database", async () => {
    const r = await call(null, "GET", "/api/v1/health");
    expect(r.status).toBe(200);
    expect(r.data).toMatchObject({ ok: true, database: "ok" });
  });

  it("documents every endpoint it serves", async () => {
    const { OPS } = await import("../src/openapi.ts");
    const documented = new Set(OPS.map((o) => `${o.method.toUpperCase()} ${o.path}`));
    const served = app.routes.filter((r) => r.path.startsWith("/api/v1/") && !r.path.includes("*") && r.method !== "ALL").map((r) => `${r.method} ${r.path.replace(/\/$/, "")}`);
    expect(served.length).toBeGreaterThan(40);
    for (const r of served) expect(documented, `${r} is not in the OpenAPI document`).toContain(r);
  });

  it("answers unknown API paths with JSON 404", async () => {
    const r = await call(null, "GET", "/api/v1/nope");
    expect(r.status).toBe(404);
    expect(r.data.error.message).toBeTruthy();
  });

  it("rejects a boundary outside Nigeria", async () => {
    const ghana = { type: "Polygon", coordinates: [[[-0.2, 5.6], [-0.19, 5.6], [-0.19, 5.61], [-0.2, 5.61], [-0.2, 5.6]]] };
    const r = await call(null, "POST", "/api/v1/analyses", { polygon: ghana });
    expect(r.status).toBe(422);
    expect(JSON.stringify(r.data)).toContain("outside Nigeria");
  });
});

describe("sign-in and staff", () => {
  it("needs a valid session and an active staff profile", async () => {
    expect((await call(null, "GET", "/api/v1/me")).status).toBe(401);
    expect((await call("not-a-token", "GET", "/api/v1/me")).status).toBe(401);
    expect((await call(await tokenFor(crypto.randomUUID()), "GET", "/api/v1/me")).status).toBe(403);
    expect((await call(await tokenFor(agent.id, { issuer: "https://other.supabase.co/auth/v1" }), "GET", "/api/v1/me")).status).toBe(401);
    expect((await call(await tokenFor(agent.id, { expiresIn: "-1m" }), "GET", "/api/v1/me")).status).toBe(401);
    const inactive = await staff("agent", { active: false });
    expect((await call(inactive.token, "GET", "/api/v1/me")).status).toBe(403);
    const me = await call(agent.token, "GET", "/api/v1/me");
    expect(me.status).toBe(200);
    expect(me.data.user).toMatchObject({ id: agent.id, role: "agent" });
  });

  it("checks roles", async () => {
    expect((await call(agent.token, "GET", "/api/v1/staff")).status).toBe(403);
    expect((await call(agent.token, "PATCH", "/api/v1/policy", { lending: { graceDays: 20 } })).status).toBe(403);
    expect((await call(dealerUser.token, "GET", "/api/v1/farmers")).status).toBe(403);
    expect((await call(officer.token, "GET", "/api/v1/settlement/payouts")).status).toBe(200);
  });

  it("lets an admin create staff with a one-time password", async () => {
    const r = await call(admin.token, "POST", "/api/v1/staff", { email: "Grace.Ayuba@Example.com", fullName: "Grace Ayuba", role: "agent", title: "Field agent, Bida" });
    expect(r.status, r.text).toBe(201);
    expect(r.data.temporaryPassword).toMatch(/^[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-[A-Za-z0-9]{4}-\d$/);
    expect(r.data.staff).toMatchObject({ email: "grace.ayuba@example.com", role: "agent", mustChangePassword: true, active: true });
    expect((await call(admin.token, "POST", "/api/v1/staff", { email: "grace.ayuba@example.com", fullName: "Again", role: "agent" })).status).toBe(409);
    expect((await call(admin.token, "POST", "/api/v1/staff", { email: "shop@example.com", fullName: "No Shop", role: "dealer" })).status).toBe(422);

    const id = r.data.staff.id;
    const token = await tokenFor(id);
    expect((await call(token, "GET", "/api/v1/me")).data.user.mustChangePassword).toBe(true);
    expect((await call(token, "POST", "/api/v1/me/password-changed")).status).toBe(200);
    expect((await call(token, "GET", "/api/v1/me")).data.user.mustChangePassword).toBe(false);

    const promoted = await call(admin.token, "PATCH", `/api/v1/staff/${id}`, { role: "officer" });
    expect(promoted.data.role).toBe("officer");
    const reset = await call(admin.token, "POST", `/api/v1/staff/${id}/reset-password`);
    expect(reset.data.staff.mustChangePassword).toBe(true);
    expect(reset.data.temporaryPassword).not.toBe(r.data.temporaryPassword);
    expect((await call(admin.token, "PATCH", `/api/v1/staff/${admin.id}`, { active: false })).status).toBe(409);
    const off = await call(admin.token, "PATCH", `/api/v1/staff/${id}`, { active: false });
    expect(off.data.active).toBe(false);
    expect((await call(token, "GET", "/api/v1/me")).status).toBe(403);
  });
});

describe("lending on real fields", () => {
  let ada: Json;
  let bidaField: Json;
  let app1: Json;
  let loan: Json;

  it("registers a farmer with consent and checks the BVN", async () => {
    ada = await newFarmer({ firstName: "Ada", lastName: "Musa", phone: "08033445566", bvn: "22144556677" });
    expect(ada).toMatchObject({ bvnVerified: true, bvnMasked: "•••••••6677", trained: true });
    const row = (await pg.query<{ bvn_hash: string }>("SELECT bvn_hash FROM farmers WHERE id = $1", [ada.id])).rows[0];
    expect(row.bvn_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(row)).not.toContain("22144556677");

    expect((await call(agent.token, "POST", "/api/v1/farmers", { firstName: "Ada", lastName: "Musa", phone: "08033445566", consent: true })).status).toBe(409);
    expect((await call(agent.token, "POST", "/api/v1/farmers", { firstName: "Bello", lastName: "Sani", phone: "08033445567", bvn: "22144556677", consent: true })).status).toBe(409);
    expect((await call(agent.token, "POST", "/api/v1/farmers", { firstName: "No", lastName: "Consent", phone: "08033445568" })).status).toBe(422);
    const mismatch = await newFarmer({ firstName: "Uche", lastName: "Obi", phone: "08033445569", bvn: "22144556000" });
    expect(mismatch.bvnVerified).toBe(false);
  });

  it("maps the field and refuses an overlapping boundary", async () => {
    bidaField = await newField(ada.id, "showcase-bida", "rice");
    expect(bidaField.areaHa).toBeGreaterThan(0.1);
    const again = await call(agent.token, "POST", "/api/v1/farms", { farmerId: ada.id, polygon: fields["showcase-bida"].polygon, crop: "rice" });
    expect(again.status).toBe(409);
  });

  it("scores an application from space in one streamed request", async () => {
    setToday("2026-05-20");
    const { ev, application } = await streamApplication(bidaField.id, 2026);
    expect(ev.filter((e) => e.event === "observation").length).toBeGreaterThan(50);
    expect(ev.some((e) => e.event === "done")).toBe(true);
    expect(application.status).toBe("APPROVED");
    expect(application.score).toBeGreaterThanOrEqual(65);
    expect(application.offer.eligible).toBe(true);
    expect(application.assessment.seasons.length).toBeGreaterThan(5);
    app1 = application;
    const dup = await call(agent.token, "POST", "/api/v1/applications/stream", { farmId: bidaField.id, seasonYear: 2026 });
    expect(dup.status).toBe(409);
  });

  it("declines land that has never been farmed", async () => {
    const town = await newFarmer({ firstName: "Musa", lastName: "Garba", phone: "08033445570", bvn: "22144556678" });
    const field = await newField(town.id, "control-gwagwalada-town", "maize");
    const { application } = await streamApplication(field.id, 2026);
    expect(application).toMatchObject({ status: "DECLINED", ghost: true });
    expect(application.score).toBeLessThanOrEqual(15);
    const approve = await call(officer.token, "POST", `/api/v1/applications/${application.id}/decision`, { action: "approve" });
    expect(approve.status).toBe(409);
  });

  it("only an officer can decide", async () => {
    expect((await call(agent.token, "POST", `/api/v1/applications/${app1.id}/decision`, { action: "decline" })).status).toBe(403);
  });

  it("opens no loan until an officer has checked the land evidence", async () => {
    expect(app1.collective).toMatchObject({ id: coopId, status: "VERIFIED" });
    expect(app1.readiness.find((c: Json) => c.key === "collective").ok).toBe(true);
    expect(app1.readiness.find((c: Json) => c.key === "land").ok).toBe(false);
    const early = await call(agent.token, "POST", `/api/v1/applications/${app1.id}/otp`);
    expect(early.status).toBe(409);
    expect(early.data.error.message).toMatch(/No land evidence/);

    // Only the collective's chair or secretary can vouch for who farms the field.
    expect((await call(agent.token, "POST", `/api/v1/farms/${bidaField.id}/land`, { ...landBody("Ada Musa"), attestedBy: "A Stranger" })).status).toBe(422);
    const captured = await call(agent.token, "POST", `/api/v1/farms/${bidaField.id}/land`, landBody("Ada Musa"));
    expect(captured.status, captured.text).toBe(201);
    expect(captured.data.farm.land).toMatchObject({ status: "SUBMITTED", tenure: "ALLOCATION_LETTER", attestedBy: CHAIR });
    const alerts = await call(officer.token, "GET", "/api/v1/alerts?status=OPEN");
    expect(alerts.data.some((a: Json) => a.type === "LAND" && a.farmId === bidaField.id)).toBe(true);

    expect((await call(agent.token, "POST", `/api/v1/farms/${bidaField.id}/land/check`, { outcome: "VERIFIED" })).status).toBe(403);
    const checked = await call(officer.token, "POST", `/api/v1/farms/${bidaField.id}/land/check`, { outcome: "VERIFIED" });
    expect(checked.data.farm.land.status).toBe("VERIFIED");
    const ready = await call(agent.token, "GET", `/api/v1/applications/${app1.id}`);
    expect(ready.data.readiness.every((c: Json) => c.ok)).toBe(true);
    const left = await call(officer.token, "GET", "/api/v1/alerts?status=OPEN");
    expect(left.data.some((a: Json) => a.type === "LAND" && a.farmId === bidaField.id)).toBe(false);
  });

  it("accepts with the code texted to the farmer and issues vouchers", async () => {
    const otp = await call(agent.token, "POST", `/api/v1/applications/${app1.id}/otp`);
    expect(otp.status, otp.text).toBe(200);
    expect(otp.data).toEqual({ sent: true, to: "0803•••566" });
    const code = lastCode("08033445566");
    expect(code).toMatch(/^\d{6}$/);
    const logged = (await pg.query<{ body: string; status: string }>("SELECT body, status FROM sms WHERE kind = 'OTP' ORDER BY id DESC LIMIT 1")).rows[0];
    expect(logged.status).toBe("SENT");
    expect(logged.body).not.toContain(code!);
    expect(logged.body).toContain("••••••");

    expect((await call(agent.token, "POST", `/api/v1/applications/${app1.id}/accept`, { otp: code === "000000" ? "111111" : "000000" })).status).toBe(422);
    const r = await call(agent.token, "POST", `/api/v1/applications/${app1.id}/accept`, { otp: code });
    expect(r.status, r.text).toBe(201);
    loan = r.data;
    expect(loan.state).toBe("ACCEPTED");
    expect(loan.paymentRef).toMatch(/^SKR-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(loan.vouchers.map((v: Json) => [v.tranche, v.status])).toEqual([
      [1, "ISSUED"],
      [2, "HELD"],
    ]);
  });

  it("records consent signed in person (officers only)", async () => {
    const bala = await newFarmer({ firstName: "Bala", lastName: "Yusuf", phone: "08033445571", bvn: "22144556679" });
    const field = await newField(bala.id, "showcase-kachia", "maize");
    const { application } = await streamApplication(field.id, 2026);
    expect(application.status).toBe("APPROVED");
    expect((await call(agent.token, "POST", `/api/v1/applications/${application.id}/accept-in-person`, { formRef: "CF-2026-0001" })).status).toBe(403);
    const blocked = await call(officer.token, "POST", `/api/v1/applications/${application.id}/accept-in-person`, { formRef: "CF-2026-0001" });
    expect(blocked.status).toBe(409);
    await verifiedLand(field.id, "Bala Yusuf");
    const r = await call(officer.token, "POST", `/api/v1/applications/${application.id}/accept-in-person`, { formRef: "CF-2026-0001" });
    expect(r.status, r.text).toBe(201);
    expect(r.data.events.some((e: Json) => /signed consent form \(CF-2026-0001\)/.test(e.message))).toBe(true);
    expect(r.data.collective).toMatchObject({ id: coopId });
  });

  let payoutId = "";
  it("lets the dealer hand over inputs once and queues the bank payment", async () => {
    const t1 = loan.vouchers[0].code;
    const t2 = loan.vouchers[1].code;
    const r = await call(dealerUser.token, "POST", `/api/v1/vouchers/${t1}/redeem`, {});
    expect(r.status, r.text).toBe(200);
    expect(r.data.payout.status).toBe("PENDING");
    payoutId = r.data.payout.id;
    expect((await call(dealerUser.token, "POST", `/api/v1/vouchers/${t1}/redeem`, {})).status).toBe(409);
    expect((await call(dealerUser.token, "POST", `/api/v1/vouchers/${t2}/redeem`, {})).status).toBe(409);
    const l = await call(agent.token, "GET", `/api/v1/loans/${loan.id}`);
    expect(l.data.state).toBe("ACTIVE");
    expect(l.data.disbursed).toBe(loan.vouchers[0].amount);
    expect(l.data.outstanding).toBe(loan.vouchers[0].amount + loan.interest + loan.insurance);
  });

  it("settles a dealer payment with the bank's reference", async () => {
    const pending = await call(officer.token, "GET", "/api/v1/settlement/payouts?status=PENDING");
    expect(pending.data.map((p: Json) => p.id)).toContain(payoutId);
    const csv = await call(officer.token, "GET", "/api/v1/settlement/payouts.csv");
    expect(csv.text.split("\n")[0]).toContain("instruction_id");
    expect(csv.text).toContain(payoutId);
    expect((await call(officer.token, "POST", `/api/v1/settlement/payouts/${payoutId}`, { outcome: "SETTLED" })).status).toBe(422);
    const done = await call(officer.token, "POST", `/api/v1/settlement/payouts/${payoutId}`, { outcome: "SETTLED", bankReference: "FT26290ABCD" });
    expect(done.data).toMatchObject({ status: "SETTLED", bank_reference: "FT26290ABCD" });
    expect((await call(officer.token, "POST", `/api/v1/settlement/payouts/${payoutId}`, { outcome: "SETTLED", bankReference: "again" })).status).toBe(409);
    const l = await call(agent.token, "GET", `/api/v1/loans/${loan.id}`);
    expect(l.data.journal.map((j: Json) => j.kind)).toContain("DEALER_PAID");
    expect(l.data.vouchers[0].settledAt).toBeTruthy();
  });

  it("checks the crop from space and acts on what it sees", async () => {
    setToday("2026-09-15");
    const r = await call(agent.token, "POST", `/api/v1/loans/${loan.id}/monitor`, {});
    expect(r.status, r.text).toBe(200);
    const m = r.data.monitor;
    expect(m.asOf).toBe("2026-09-15");
    expect(["HEALTHY", "WATCH", "STRESS", "FLOOD", "NO_DATA"]).toContain(m.health);
    const t2 = r.data.vouchers.find((v: Json) => v.tranche === 2);
    // Tranche 2 is released exactly when the satellites confirm the crop.
    expect(t2.status).toBe(m.trancheAction === "RELEASE" ? "ISSUED" : "HELD");
    expect(r.data.season.observed.length).toBeGreaterThan(0);
  });

  it("takes repayments recorded with the bank's reference", async () => {
    setToday("2026-10-01");
    const before = await call(agent.token, "GET", `/api/v1/loans/${loan.id}`);
    const owed = before.data.outstanding;
    expect((await call(agent.token, "POST", `/api/v1/loans/${loan.id}/repayments`, { amount: 1000, channel: "BRANCH", bankReference: "TELLER-1" })).status).toBe(403);
    const part = await call(officer.token, "POST", `/api/v1/loans/${loan.id}/repayments`, { amount: 50_000, channel: "BRANCH", bankReference: "TELLER-1" });
    expect(part.status, part.text).toBe(201);
    expect(part.data.outstanding).toBe(owed - 50_000);
    expect((await call(officer.token, "POST", `/api/v1/loans/${loan.id}/repayments`, { amount: 1000, channel: "BRANCH", bankReference: "TELLER-1" })).status).toBe(409);
    expect((await call(officer.token, "POST", `/api/v1/loans/${loan.id}/repayments`, { amount: owed, channel: "TRANSFER", bankReference: "FT-TOO-MUCH" })).status).toBe(422);
    const rest = await call(officer.token, "POST", `/api/v1/loans/${loan.id}/repayments`, { amount: owed - 50_000, channel: "TRANSFER", bankReference: "FT26300XYZ" });
    expect(rest.data).toMatchObject({ outstanding: 0, state: "REPAID" });
    const farmer = await call(agent.token, "GET", `/api/v1/farmers/${ada.id}`);
    expect(farmer.data.priorOnTimeLoans).toBe(1);
  });

  it("keeps every journal entry balanced", async () => {
    const rows = (await pg.query<{ postings: { debit: number; credit: number }[] }>("SELECT postings FROM journal")).rows;
    expect(rows.length).toBeGreaterThan(3);
    for (const r of rows) {
      const d = r.postings.reduce((a, p) => a + p.debit, 0);
      const c = r.postings.reduce((a, p) => a + p.credit, 0);
      expect(Math.round(d * 100)).toBe(Math.round(c * 100));
    }
  });

  let nextApp: Json;
  it("finances the same field again next season, rotated to another crop with a legume companion", async () => {
    setToday("2026-10-20");
    // Ada repaid on time, so she is back on the list for next season at the next step of the ladder.
    const ready = await call(officer.token, "GET", "/api/v1/portfolio/returning");
    const ada1 = ready.data.find((r: Json) => r.farmerId === ada.id);
    expect(ada1).toMatchObject({ status: "READY", repaidOnTimeLoans: 1, nextLimit: 900_000 });
    expect(ada1.lastLoan.onTime).toBe(true);

    expect((await call(agent.token, "POST", "/api/v1/applications", { farmId: bidaField.id, seasonYear: 2027, crop: "rice", companionCrop: "cowpea" })).status).toBe(422);
    const r = await call(agent.token, "POST", "/api/v1/applications/stream", { farmId: bidaField.id, seasonYear: 2027, crop: "sorghum", companionCrop: "cowpea" });
    expect(r.status, r.text).toBe(200);
    nextApp = events(r.text).find((e) => e.event === "application")!.data;
    expect(nextApp).toMatchObject({ seasonYear: 2027, crop: "sorghum", companionCrop: "cowpea" });
    expect(nextApp.offer.companion).toBe("cowpea");
    expect(nextApp.offer.items.map((i: Json) => i.key)).toContain("cowpea-seed");
    expect(nextApp.offer.expectedRevenue).toBeLessThan(nextApp.offer.bestRevenue);
    expect(nextApp.farm.crop).toBe("sorghum");
    // Last season's application keeps the crop it was made for.
    expect((await call(agent.token, "GET", `/api/v1/applications/${app1.id}`)).data.crop).toBe("rice");

    const after = await call(officer.token, "GET", "/api/v1/portfolio/returning");
    expect(after.data.find((x: Json) => x.farmerId === ada.id)).toMatchObject({ status: "APPLIED", nextApplication: { id: nextApp.id } });
  });

  it("won't finance a field that still has an open loan", async () => {
    const bala = (await call(agent.token, "GET", "/api/v1/farmers?q=Bala")).data.items[0];
    const farm = (await call(agent.token, "GET", `/api/v1/farms?farmerId=${bala.id}`)).data[0];
    const r = await call(agent.token, "POST", "/api/v1/applications", { farmId: farm.id, seasonYear: 2027 });
    expect(r.status).toBe(409);
    expect(r.data.error.message).toMatch(/open loan/);
  });

  it("takes a paper consent form from the agent for an officer to confirm", async () => {
    if (nextApp.status === "REVIEW") await call(officer.token, "POST", `/api/v1/applications/${nextApp.id}/decision`, { action: "approve", note: "Agent visited the field." });
    const sent = await call(agent.token, "POST", `/api/v1/applications/${nextApp.id}/consent-form`, { formRef: "CF-2027-0001" });
    expect(sent.status, sent.text).toBe(202);
    expect(sent.data.application.consentForm.ref).toBe("CF-2027-0001");
    expect(sent.data.application.status).toBe("APPROVED");
    const waiting = await call(officer.token, "GET", "/api/v1/applications?consent=waiting");
    expect(waiting.data.map((a: Json) => a.id)).toContain(nextApp.id);
    const alerts = await call(officer.token, "GET", "/api/v1/alerts?status=OPEN");
    expect(alerts.data.some((a: Json) => a.type === "CONSENT")).toBe(true);

    const back = await call(officer.token, "POST", `/api/v1/applications/${nextApp.id}/consent-form/return`, { note: "The form isn't signed." });
    expect(back.data.consentForm).toBeNull();
    await call(agent.token, "POST", `/api/v1/applications/${nextApp.id}/consent-form`, { formRef: "CF-2027-0002" });

    const open = await call(officer.token, "POST", `/api/v1/applications/${nextApp.id}/consent-form`, { formRef: "CF-2027-0002" });
    expect(open.status, open.text).toBe(201);
    expect(open.data.loan).toMatchObject({ crop: "sorghum", companionCrop: "cowpea", state: "ACCEPTED" });
    const t1Items = open.data.loan.vouchers.find((v: Json) => v.tranche === 1).items.map((i: Json) => i.name).join();
    expect(t1Items).toMatch(/cowpea/i);
    const left = await call(officer.token, "GET", "/api/v1/alerts?status=OPEN");
    expect(left.data.some((a: Json) => a.type === "CONSENT")).toBe(false);
  });

  it("serves farmers over USSD", async () => {
    const ussd = (text: string) =>
      Promise.resolve(
        app.request("/api/v1/ussd", {
          method: "POST",
          headers: { "content-type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({ sessionId: "AT1", serviceCode: "*326*77#", phoneNumber: "+2348033445571", text }),
        }),
      ).then((r) => r.text());
    expect(await ussd("")).toMatch(/^CON SkyScore/);
    expect(await ussd("1")).toMatch(/^END Maize input loan/);
    expect(await ussd("2")).toMatch(/reference SKR-[A-Z0-9]{4}-[A-Z0-9]{4}/);
    expect(await ussd("5")).toMatch(/call you back/);
    const alerts = await call(agent.token, "GET", "/api/v1/alerts?status=OPEN");
    expect(alerts.data.some((a: Json) => a.type === "CALLBACK" && a.farmerName === "Bala Yusuf")).toBe(true);
    const stranger = await app.request("/api/v1/ussd", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ sessionId: "AT2", phoneNumber: "+2348099999999", text: "" }),
    });
    expect(await stranger.text()).toMatch(/^END This number isn't registered/);
  });
});

describe("operations", () => {
  it("validates and versions credit policy changes", async () => {
    const bad = await call(officer.token, "PATCH", "/api/v1/policy", { score: { weights: { history: 90 } } });
    expect(bad.status).toBe(422);
    const ok = await call(officer.token, "PATCH", "/api/v1/policy", { lending: { graceDays: 20 } });
    expect(ok.status, ok.text).toBe(200);
    expect(ok.data.lending.graceDays).toBe(20);
    const v = ok.data.version;
    const versions = await call(officer.token, "GET", "/api/v1/policy/versions");
    expect(versions.data[0].version).toBe(v);
    const reset = await call(officer.token, "POST", "/api/v1/policy/reset");
    expect(reset.data.version).toBe(v + 1);
    expect(reset.data.lending.graceDays).toBe(15);
  });

  it("registers and updates agro-dealers", async () => {
    const r = await call(officer.token, "POST", "/api/v1/dealers", { name: "Kuje Agro Hub", state: "FCT", bankName: "Ecobank", accountNo: "0987654321", accountName: "Kuje Agro Hub Ltd" });
    expect(r.status, r.text).toBe(201);
    expect(r.data.accountNoMasked).toBe("••••••4321");
    const off = await call(officer.token, "PATCH", `/api/v1/dealers/${r.data.id}`, { active: false });
    expect(off.data.active).toBe(false);
    expect((await call(agent.token, "POST", "/api/v1/dealers", { name: "Nope" })).status).toBe(403);
  });

  it("runs the daily checks only with the cron secret", async () => {
    expect((await call(null, "GET", "/api/v1/cron/daily")).status).toBe(401);
    expect((await call("wrong", "GET", "/api/v1/cron/daily")).status).toBe(401);
    await pg.query(
      "INSERT INTO vouchers(code, loan_id, tranche, amount, items, status, issued_at, expires_at) SELECT 'SKV-OLD', id, 2, 1000, '[]', 'ISSUED', now(), '2026-01-01' FROM loans LIMIT 1",
    );
    const r = await call("test-cron-secret", "GET", "/api/v1/cron/daily");
    expect(r.status, r.text).toBe(200);
    expect(r.data).toHaveProperty("checked");
    expect(r.data.expired).toBeGreaterThanOrEqual(1);
    expect((await pg.query<{ status: string }>("SELECT status FROM vouchers WHERE code = 'SKV-OLD'")).rows[0].status).toBe("EXPIRED");
    expect((await pg.query("SELECT 1 FROM vouchers WHERE status = 'ISSUED' AND expires_at < $1", [r.data.date])).rows).toHaveLength(0);
  });

  it("reports the portfolio from the ledger", async () => {
    const s = await call(officer.token, "GET", "/api/v1/portfolio/summary");
    expect(s.data.farmers).toBe(4);
    expect(s.data.ghostFarmsBlocked).toBe(1);
    expect(s.data.money.repaid).toBeGreaterThan(0);
    const map = await call(officer.token, "GET", "/api/v1/portfolio/map");
    expect(map.data.features.some((f: Json) => f.properties.status === "GHOST")).toBe(true);
    const stats = await call(null, "GET", "/api/v1/stats");
    expect(stats.data.fieldsAnalysed).toBe(3);
  });

  it("shows who the book lends to: the gender gap, repayment by gender and youth reach", async () => {
    await pg.query("UPDATE farmers SET gender = CASE WHEN first_name = 'Ada' THEN 'female' ELSE 'male' END, birth_year = CASE WHEN first_name = 'Ada' THEN 2000 ELSE 1975 END");
    const s = (await call(officer.token, "GET", "/api/v1/portfolio/summary")).data;
    // Ada's 2026 rice loan was repaid before its due date; Bala's and Ada's 2027 loans are still running.
    expect(s).toMatchObject({ closedLoans: 1, repaymentRate: 100, onTimeRate: 100 });
    const women = s.lens.gender.find((g: Json) => g.gender === "female");
    const men = s.lens.gender.find((g: Json) => g.gender === "male");
    expect(women).toMatchObject({ farmers: 1, loans: 2, repaymentRate: 100, onTimeRate: 100 });
    expect(women.perHectare).toBeGreaterThan(0);
    expect(men).toMatchObject({ loans: 1, repaymentRate: null });
    expect(s.lens.women.shareOfLoans).toBe(66.7);
    expect(s.lens.youth).toMatchObject({ maxAge: 35, shareOfBorrowers: 50 });
    const stats = (await call(null, "GET", "/api/v1/stats")).data;
    expect(stats).toMatchObject({ womenShareOfLoans: 66.7, onTimeRate: 100, closedLoans: 1 });
    expect(JSON.stringify(stats)).not.toMatch(/Ada|Bala|0803/);
  });

  it("says plainly when SMS can't be sent", async () => {
    const { useSmsGateway } = await import("../src/providers/sms.ts");
    const { sms } = await import("./harness.ts");
    const kemi = await newFarmer({ firstName: "Kemi", lastName: "Ade", phone: "08033445572", bvn: "22144556680" });
    await pg.query(
      "INSERT INTO farms(id, farmer_id, name, polygon, polygon_key, area_ha, lng, lat, crop) SELECT 'farm_sms', $1, name, polygon, polygon_key || '-x', area_ha, lng + 1, lat, crop FROM farms LIMIT 1",
      [kemi.id],
    );
    await pg.query(
      "INSERT INTO applications(id, farm_id, farmer_id, collective_id, status, season_year, crop, offer) SELECT 'app_sms', 'farm_sms', $1, $2, 'APPROVED', 2026, crop, offer FROM applications WHERE offer IS NOT NULL LIMIT 1",
      [kemi.id, coopId],
    );
    await pg.query(
      "INSERT INTO land_records(id, farm_id, tenure, issued_by, holder_name, attested_by, boundary_witness, status) VALUES('land_sms', 'farm_sms', 'FAMILY_LAND', 'The Ade family head', 'Kemi Ade', $1, 'A neighbour', 'VERIFIED')",
      [CHAIR],
    );
    useSmsGateway(null);
    try {
      const r = await call(agent.token, "POST", "/api/v1/applications/app_sms/otp");
      expect(r.status).toBe(503);
      expect(r.data.error.message).toMatch(/SMS isn't configured/);
    } finally {
      useSmsGateway({ name: "test", send: async (to, body) => (sms.push({ to, body }), { provider: "test", messageId: "x" }) });
    }
  });

  it("sends no SMS to a farmer who switched it off", async () => {
    const farmerId = (await pg.query<{ farmer_id: string }>("SELECT farmer_id FROM applications WHERE id = 'app_sms'")).rows[0].farmer_id;
    const off = await call(agent.token, "POST", `/api/v1/farmers/${farmerId}/sms`, { on: false });
    expect(off.data.farmer.smsOk).toBe(false);
    const r = await call(agent.token, "POST", "/api/v1/applications/app_sms/otp");
    expect(r.status).toBe(409);
    expect(r.data.error.message).toMatch(/switched off/);
    await call(agent.token, "POST", `/api/v1/farmers/${farmerId}/sms`, { on: true });
    expect((await call(agent.token, "POST", "/api/v1/applications/app_sms/otp")).status).toBe(200);
  });
});

describe("public explorer", () => {
  it("analyses a field in one streamed request with an offer per crop", async () => {
    const r = await call(null, "POST", "/api/v1/analyses/stream", { polygon: fields["showcase-kachia"].polygon, crop: "maize" });
    const ev = events(r.text);
    const result = ev.find((e) => e.event === "result")?.data;
    expect(result.ready).toBe(true);
    expect(result.score.score).toBeGreaterThan(50);
    expect(Object.keys(result.offers)).toEqual(expect.arrayContaining(["maize", "rice", "sorghum"]));
    expect(result.frames.length).toBeGreaterThan(0);
  });
});

describe("collectives and land", () => {
  it("registers a collective and verifies it with a second pair of eyes", async () => {
    const base = { kind: "COOPERATIVE", state: "Kaduna", registrar: "Kaduna State Department of Cooperatives", chairName: "Yakubu Danjuma", membersDeclared: 25 };
    expect((await call(agent.token, "POST", "/api/v1/collectives", { ...base, name: "Too Small Cooperative", regNo: "KDS/COOP/1", membersDeclared: 6 })).status).toBe(422);
    const r = await call(officer.token, "POST", "/api/v1/collectives", { ...base, name: "Kachia Grains Youth Cooperative", regNo: "KDS/COOP/2" });
    expect(r.status, r.text).toBe(201);
    expect((await call(agent.token, "POST", `/api/v1/collectives/${r.data.id}/verify`, {})).status).toBe(403);
    const own = await call(officer.token, "POST", `/api/v1/collectives/${r.data.id}/verify`, {});
    expect(own.status).toBe(409);
    expect(own.data.error.message).toMatch(/Someone else/);
    const second = await staff("officer");
    const v = await call(second.token, "POST", `/api/v1/collectives/${r.data.id}/verify`, { note: "Certificate checked." });
    expect(v.data).toMatchObject({ status: "VERIFIED", regNo: "KDS/COOP/2" });
    expect((await call(agent.token, "POST", "/api/v1/collectives", { ...base, name: "Copycat Cooperative", regNo: "kds/coop/2" })).status).toBe(409);

    const bare = await call(agent.token, "POST", "/api/v1/collectives", { name: "Zaria Maize Growers", kind: "ASSOCIATION", state: "Kaduna" });
    const missing = await call(officer.token, "POST", `/api/v1/collectives/${bare.data.id}/verify`, {});
    expect(missing.status).toBe(422);
    expect(missing.data.error.message).toMatch(/registration number/);

    // A verified collective whose registration details change is checked again.
    const edited = await call(agent.token, "PATCH", `/api/v1/collectives/${r.data.id}`, { regNo: "KDS/COOP/22" });
    expect(edited.data.status).toBe("PENDING");
    const list = await call(agent.token, "GET", "/api/v1/collectives");
    expect(list.data.find((c: Json) => c.id === coopId)).toMatchObject({ status: "VERIFIED", members: 5 });
  });

  it("takes applications only through a collective", async () => {
    const musa = (await call(agent.token, "GET", "/api/v1/farmers?q=Musa Garba")).data.items[0];
    const field = (await call(agent.token, "GET", `/api/v1/farms?farmerId=${musa.id}`)).data[0];
    const out = await call(agent.token, "POST", `/api/v1/farmers/${musa.id}/collective`, { collectiveId: null });
    expect(out.data.farmer.collective).toBeNull();
    const alone = await call(agent.token, "POST", "/api/v1/applications", { farmId: field.id, seasonYear: 2027 });
    expect(alone.status).toBe(409);
    expect(alone.data.error.message).toMatch(/isn't in a collective/);
    const back = await call(agent.token, "POST", `/api/v1/farmers/${musa.id}/collective`, { collectiveId: coopId, role: "MEMBER" });
    expect(back.data.farmer.collective).toMatchObject({ id: coopId, status: "VERIFIED" });
  });

  it("refuses a boundary that takes in another farmer's field and flags the claim", async () => {
    const bala = (await call(agent.token, "GET", "/api/v1/farmers?q=Bala")).data.items[0];
    const balaField = (await call(agent.token, "GET", `/api/v1/farms?farmerId=${bala.id}`)).data[0];
    const ring = fields["showcase-kachia"].polygon.coordinates[0] as [number, number][];
    const xs = ring.map((p) => p[0]);
    const shift = (Math.max(...xs) - Math.min(...xs)) * 0.3;
    const moved = { type: "Polygon", coordinates: [ring.map(([x, y]) => [x + shift, y])] };
    const grabber = await newFarmer({ firstName: "Sani", lastName: "Bawa", phone: "08033445573" });
    const r = await call(agent.token, "POST", "/api/v1/farms", { farmerId: grabber.id, polygon: moved, crop: "maize", mapMethod: "gps" });
    expect(r.status).toBe(409);
    expect(r.data.error.message).toMatch(/registered to Bala Yusuf/);
    const alerts = await call(officer.token, "GET", "/api/v1/alerts?status=OPEN");
    expect(alerts.data.some((a: Json) => a.type === "LAND_CLAIM" && a.farmId === balaField.id)).toBe(true);
  });

  it("checks who may farm the land, and lets nobody check their own capture", async () => {
    const musa = (await call(agent.token, "GET", "/api/v1/farmers?q=Musa Garba")).data.items[0];
    const field = (await call(agent.token, "GET", `/api/v1/farms?farmerId=${musa.id}`)).data[0];
    const path = `/api/v1/farms/${field.id}/land`;
    // A field in someone else's name needs that person's written consent.
    const husband = { ...landBody("Garba Musa"), tenure: "FAMILY_LAND", issuedBy: "The Garba family head" };
    expect((await call(agent.token, "POST", path, husband)).status).toBe(422);
    expect((await call(agent.token, "POST", path, { ...husband, holderRelation: "father" })).status).toBe(422);
    expect((await call(agent.token, "POST", path, { ...husband, holderRelation: "father", holderConsent: true })).status).toBe(201);
    // Certificates carry a number; leases carry an end date that hasn't passed.
    expect((await call(agent.token, "POST", path, { ...landBody("Musa Garba"), tenure: "CERTIFICATE_OF_OCCUPANCY", issuedBy: "Niger State Government" })).status).toBe(422);
    expect((await call(agent.token, "POST", path, { ...landBody("Musa Garba"), tenure: "LEASE", issuedBy: "Alhaji Bawa, landlord" })).status).toBe(422);
    expect((await call(agent.token, "POST", path, { ...landBody("Musa Garba"), tenure: "LEASE", issuedBy: "Alhaji Bawa, landlord", validUntil: "2020-01-01" })).status).toBe(422);
    // An executive can't vouch for their own field.
    await call(agent.token, "PATCH", `/api/v1/collectives/${coopId}`, { secretaryName: "Musa Garba" });
    const selfAttested = await call(agent.token, "POST", path, { ...landBody("Musa Garba"), attestedBy: "Musa Garba" });
    expect(selfAttested.status).toBe(422);
    expect(selfAttested.data.error.message).toMatch(/can't attest their own field/);
    const restored = await call(agent.token, "PATCH", `/api/v1/collectives/${coopId}`, { secretaryName: "Isah Kolo" });
    expect(restored.data.status).toBe("VERIFIED");

    // An officer who captures evidence can't verify it; rejection needs a reason.
    const officerCapture = await call(officer.token, "POST", path, { ...landBody("Musa Garba"), tenure: "CUSTOMARY_RIGHT", documentRef: "NGS/CRO/2211", issuedBy: "Gbako Local Government" });
    expect(officerCapture.status, officerCapture.text).toBe(201);
    const self = await call(officer.token, "POST", `${path}/check`, { outcome: "VERIFIED" });
    expect(self.status).toBe(409);
    const second = await staff("officer");
    expect((await call(second.token, "POST", `${path}/check`, { outcome: "REJECTED" })).status).toBe(422);
    const rejected = await call(second.token, "POST", `${path}/check`, { outcome: "REJECTED", note: "The right of occupancy names a different plot." });
    expect(rejected.data.farm.land).toMatchObject({ status: "REJECTED", note: "The right of occupancy names a different plot." });
    const history = await call(agent.token, "GET", path);
    expect(history.data.map((h: Json) => h.status)).toEqual(["REJECTED", "REPLACED"]);
  });

  it("holds every member back while one is in arrears, until the collective pays", async () => {
    const ada = (await call(agent.token, "GET", "/api/v1/farmers?q=Ada Musa")).data.items[0];
    const loans = (await call(agent.token, "GET", `/api/v1/loans?farmerId=${ada.id}`)).data;
    const open = loans.find((l: Json) => l.seasonYear === 2027);
    const t1 = open.vouchers.find((v: Json) => v.tranche === 1).code;
    expect((await call(dealerUser.token, "POST", `/api/v1/vouchers/${t1}/redeem`, {})).status).toBe(200);
    // Moving collective isn't possible with a loan open through this one.
    const other = await verifiedCollective("Lemu Women Farmers Cooperative");
    expect((await call(agent.token, "POST", `/api/v1/farmers/${ada.id}/collective`, { collectiveId: other })).status).toBe(409);

    // A month past the due date, the daily run finds Ada overdue and tells the collective's chair.
    const after = new Date(new Date(`${open.dueDate}T00:00:00Z`).getTime() + 30 * 86_400_000).toISOString().slice(0, 10);
    setToday(after);
    const cron = await call("test-cron-secret", "GET", "/api/v1/cron/daily");
    expect(cron.data.defaulted).toBeGreaterThanOrEqual(1);
    expect((await call(agent.token, "GET", `/api/v1/loans/${open.id}`)).data.state).toBe("DEFAULTED");
    expect(sms.some((m) => m.to === CHAIR_PHONE && /Ada Musa's SkyScore loan is overdue/.test(m.body))).toBe(true);

    const musa = (await call(agent.token, "GET", "/api/v1/farmers?q=Musa Garba")).data.items[0];
    const field = (await call(agent.token, "GET", `/api/v1/farms?farmerId=${musa.id}`)).data[0];
    const held = await call(agent.token, "POST", "/api/v1/applications", { farmId: field.id });
    expect(held.status).toBe(409);
    expect(held.data.error.message).toMatch(/1 member of Gbako Rice Youth Cooperative owes/);
    const book = await call(agent.token, "GET", `/api/v1/collectives/${coopId}`);
    expect(book.data.book.arrears.map((a: Json) => a.name)).toEqual(["Ada Musa"]);

    // The collective pays Ada's arrears from its own account.
    const owed = (await call(agent.token, "GET", `/api/v1/loans/${open.id}`)).data.outstanding;
    const paid = await call(officer.token, "POST", `/api/v1/loans/${open.id}/repayments`, { amount: owed, channel: "COLLECTIVE", bankReference: "COOP-FT-0001" });
    expect(paid.status, paid.text).toBe(201);
    expect(paid.data).toMatchObject({ outstanding: 0, state: "REPAID" });
    expect(paid.data.loan.journal.some((j: Json) => j.kind === "REPAYMENT" && j.postings.some((p: Json) => p.account === `deposit:collective:${coopId}`))).toBe(true);
    // Covering a member's arrears doesn't count as the member repaying on time.
    expect((await call(agent.token, "GET", `/api/v1/farmers/${ada.id}`)).data.priorOnTimeLoans).toBe(1);
    expect((await call(agent.token, "GET", `/api/v1/collectives/${coopId}`)).data.book.arrears).toHaveLength(0);
    const again = await call(agent.token, "POST", "/api/v1/applications/stream", { farmId: field.id });
    expect(again.status, again.text).toBe(200);
    expect(events(again.text).some((e) => e.event === "application")).toBe(true);
  });
});
