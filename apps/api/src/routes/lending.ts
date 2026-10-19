// Applications, loans and vouchers.
import { Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { requireAuth, requireRole, type AppEnv } from "../auth.ts";
import { config } from "../config.ts";
import { all } from "../db.ts";
import type { CropKey } from "@skyscore/engine";
import type { z } from "zod";
import {
  acceptApplication,
  acceptInPerson,
  createApplication,
  decideApplication,
  getApplication,
  getLoan,
  getVoucher,
  monitorLoan,
  recordRepayment,
  redeemVoucher,
  rescoreApplication,
  returnConsentForm,
  seasonChart,
  sendOtp,
  submitConsentForm,
  type ApplicationChoice,
} from "../lending.ts";
import {
  AcceptInPersonSchema,
  AcceptSchema,
  ApplicationCreateSchema,
  ConsentReturnSchema,
  DecisionSchema,
  MonitorSchema,
  RedeemSchema,
  RepaySchema,
} from "../schemas.ts";
import { ApiError, body } from "../util.ts";
import { applicationDetail, applicationDtos, loanDetail, loanDtos, voucherDto, voucherDtos, type ApplicationRow, type LoanRow, type VoucherRow } from "../views.ts";
import { pipeJob } from "./public.ts";

const STATUS = /^[A-Z_]{3,20}$/;

/** What the applicant chose for this season: crop, planting month and any companion crop. */
const choiceOf = (b: z.infer<typeof ApplicationCreateSchema>): ApplicationChoice => ({
  seasonYear: b.seasonYear,
  crop: b.crop as CropKey | undefined,
  plantingMonth: b.plantingMonth,
  companionCrop: (b.companionCrop as CropKey | null | undefined) ?? null,
});

/* ── Applications ──────────────────────────────────────────────────────── */

export const applicationRoutes = new Hono<AppEnv>();
applicationRoutes.use("*", requireAuth("agent", "officer"));

applicationRoutes.get("/", async (c) => {
  const status = c.req.query("status");
  const season = Number(c.req.query("season")) || null;
  const where: string[] = [];
  const params: unknown[] = [];
  if (status && STATUS.test(status)) {
    where.push("status = ?");
    params.push(status);
  }
  // Paper consent forms captured in the field, waiting for an officer.
  if (c.req.query("consent") === "waiting") where.push("status = 'APPROVED' AND consent_form_ref IS NOT NULL");
  if (season) {
    where.push("season_year = ?");
    params.push(season);
  }
  const rows = await all<ApplicationRow>(`SELECT * FROM applications ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT 500`, ...params);
  return c.json(await applicationDtos(rows));
});

applicationRoutes.post("/", async (c) => {
  const b = await body(c, ApplicationCreateSchema);
  const { finished, job, ...r } = await createApplication(b.farmId, c.get("user").id, choiceOf(b));
  // Serverless instances can't keep working after the response, so the request waits for the score.
  if (config.serverless) await finished;
  return c.json({ ...r, jobId: job.id, application: await applicationDetail(await getApplication(r.applicationId)) }, config.serverless ? 201 : 202);
});

/** Create an application and stream its satellite analysis; the last event carries the scored application. */
applicationRoutes.post("/stream", async (c) => {
  const b = await body(c, ApplicationCreateSchema);
  const { job, applicationId } = await createApplication(b.farmId, c.get("user").id, choiceOf(b));
  return streamSSE(c, async (stream) => {
    const open = await pipeJob(stream, job);
    if (!open) return;
    await stream.writeSSE({ event: "application", data: JSON.stringify(await applicationDetail(await getApplication(applicationId))) });
  });
});

applicationRoutes.get("/:id", async (c) => c.json(await applicationDetail(await getApplication(c.req.param("id")))));

applicationRoutes.post("/:id/decision", requireRole("officer"), async (c) => {
  const b = await body(c, DecisionSchema);
  await decideApplication(c.req.param("id"), b.action, b.note ?? "", c.get("user").id);
  return c.json(await applicationDetail(await getApplication(c.req.param("id"))));
});

applicationRoutes.post("/:id/otp", async (c) => c.json(await sendOtp(c.req.param("id"), c.get("user").id)));

applicationRoutes.post("/:id/accept", async (c) => {
  const { otp } = await body(c, AcceptSchema);
  const loanId = await acceptApplication(c.req.param("id"), otp, c.get("user").id);
  return c.json(await loanDetail(await getLoan(loanId)), 201);
});

/** Consent signed in person on the paper loan form (recorded by a loan officer). */
applicationRoutes.post("/:id/accept-in-person", requireRole("officer"), async (c) => {
  const { formRef } = await body(c, AcceptInPersonSchema);
  const loanId = await acceptInPerson(c.req.param("id"), formRef, c.get("user").id);
  return c.json(await loanDetail(await getLoan(loanId)), 201);
});

/**
 * A signed paper consent form, captured where the farmer signed it. From a loan officer it opens the loan;
 * from a field agent it waits for an officer to confirm (maker–checker).
 */
applicationRoutes.post("/:id/consent-form", async (c) => {
  const { formRef } = await body(c, AcceptInPersonSchema);
  const user = c.get("user");
  if (user.role === "officer" || user.role === "admin") {
    const loanId = await acceptInPerson(c.req.param("id"), formRef, user.id);
    return c.json({ status: "ACCEPTED", loan: await loanDetail(await getLoan(loanId)) }, 201);
  }
  const r = await submitConsentForm(c.req.param("id"), formRef, user.id);
  return c.json({ ...r, application: await applicationDetail(await getApplication(c.req.param("id"))) }, 202);
});

applicationRoutes.post("/:id/consent-form/return", requireRole("officer"), async (c) => {
  const { note } = await body(c, ConsentReturnSchema);
  await returnConsentForm(c.req.param("id"), note, c.get("user").id);
  return c.json(await applicationDetail(await getApplication(c.req.param("id"))));
});

applicationRoutes.post("/:id/rescore", requireRole("officer"), async (c) => {
  const { finished, ...r } = await rescoreApplication(c.req.param("id"), c.get("user").id);
  if (config.serverless) await finished;
  return c.json({ ...r, application: await applicationDetail(await getApplication(c.req.param("id"))) }, r.jobId && !config.serverless ? 202 : 200);
});

/* ── Loans ─────────────────────────────────────────────────────────────── */

export const loanRoutes = new Hono<AppEnv>();
loanRoutes.use("*", requireAuth("agent", "officer"));

loanRoutes.get("/", async (c) => {
  const q = c.req.query();
  const where: string[] = [];
  const params: unknown[] = [];
  if (q.state && STATUS.test(q.state)) {
    where.push("state = ?");
    params.push(q.state);
  }
  if (q.health && STATUS.test(q.health)) {
    where.push("health = ?");
    params.push(q.health);
  }
  if (q.season && Number(q.season)) {
    where.push("season_year = ?");
    params.push(Number(q.season));
  }
  if (q.farmerId) {
    where.push("farmer_id = ?");
    params.push(q.farmerId);
  }
  const rows = await all<LoanRow>(`SELECT * FROM loans ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY created_at DESC LIMIT 500`, ...params);
  return c.json(await loanDtos(rows));
});

loanRoutes.get("/:id", async (c) => {
  const loan = await getLoan(c.req.param("id"));
  return c.json({ ...(await loanDetail(loan)), season: await seasonChart(loan) });
});

loanRoutes.post("/:id/monitor", async (c) => {
  const b = await body(c, MonitorSchema);
  await monitorLoan(c.req.param("id"), b.asOf, c.get("user").id);
  const loan = await getLoan(c.req.param("id"));
  return c.json({ ...(await loanDetail(loan)), season: await seasonChart(loan) });
});

loanRoutes.post("/:id/repayments", requireRole("officer"), async (c) => {
  const b = await body(c, RepaySchema);
  const r = await recordRepayment(c.req.param("id"), b.amount, b.channel, b.bankReference, c.get("user").id);
  return c.json({ ...r, loan: await loanDetail(await getLoan(c.req.param("id"))) }, 201);
});

/* ── Vouchers (dealers redeem; agents and officers look up) ────────────── */

export const voucherRoutes = new Hono<AppEnv>();
voucherRoutes.use("*", requireAuth("dealer", "agent", "officer"));

voucherRoutes.get("/", async (c) => {
  const user = c.get("user");
  const status = c.req.query("status");
  const where: string[] = [];
  const params: unknown[] = [];
  if (user.role === "dealer") {
    where.push("dealer_id = ?");
    params.push(user.dealerId);
  } else if (c.req.query("dealerId")) {
    where.push("dealer_id = ?");
    params.push(c.req.query("dealerId"));
  }
  if (status && STATUS.test(status)) {
    where.push("status = ?");
    params.push(status);
  }
  const rows = await all<VoucherRow>(
    `SELECT * FROM vouchers ${where.length ? `WHERE ${where.join(" AND ")}` : ""} ORDER BY COALESCE(redeemed_at, issued_at) DESC NULLS LAST LIMIT 300`,
    ...params,
  );
  return c.json(await voucherDtos(rows));
});

voucherRoutes.get("/:code", async (c) => c.json(await voucherDto(await getVoucher(c.req.param("code")))));

voucherRoutes.post("/:code/redeem", requireRole("dealer", "officer"), async (c) => {
  const user = c.get("user");
  const b = await body(c, RedeemSchema);
  const dealerId = user.role === "dealer" ? user.dealerId : b.dealerId;
  if (!dealerId) throw new ApiError(422, "Choose the agro-dealer handing over the inputs.");
  const r = await redeemVoucher(c.req.param("code"), dealerId, user.id);
  return c.json({ ...r, voucher: await voucherDto(await getVoucher(r.code)) });
});
