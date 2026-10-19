// End-to-end API tests on an in-memory Postgres, with real satellite data for three saved fields.
import { beforeAll, describe, expect, it } from "vitest";
import { dealer, fields, lastCode, pg, setToday, staff, tokenFor } from "./harness.ts";

type App = { request: (path: string, init?: RequestInit) => Response | Promise<Response>; routes: { method: string; path: string }[] };
let app: App;
let admin: Awaited<ReturnType<typeof staff>>;
let officer: Awaited<ReturnType<typeof staff>>;
let agent: Awaited<ReturnType<typeof staff>>;
let dealerUser: Awaited<ReturnType<typeof staff>>;
let dealerId: string;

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

async function newFarmer(body: Record<string, unknown>) {
  const r = await call(agent.token, "POST", "/api/v1/farmers", { consent: true, trained: true, cooperative: "Local growers", ...body });
  expect(r.status, r.text).toBe(201);
  return r.data.farmer;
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
    const r = await call(officer.token, "POST", `/api/v1/applications/${application.id}/accept-in-person`, { formRef: "CF-2026-0001" });
    expect(r.status, r.text).toBe(201);
    expect(r.data.events.some((e: Json) => /signed consent form \(CF-2026-0001\)/.test(e.message))).toBe(true);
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
    await pg.query("INSERT INTO applications(id, farm_id, farmer_id, status, season_year, crop, offer) SELECT 'app_sms', 'farm_sms', $1, 'APPROVED', 2026, crop, offer FROM applications WHERE offer IS NOT NULL LIMIT 1", [
      kemi.id,
    ]);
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
