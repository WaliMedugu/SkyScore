// Administration: staff accounts (admins), the settlement queue (loan officers and admins) and the daily run (cron).
import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { requireAuth, type AppEnv } from "../auth.ts";
import { config } from "../config.ts";
import { businessDate } from "../db.ts";
import { listPayouts, payoutsCsv, runDailyChecks, settlePayout } from "../lending.ts";
import { PayoutSettleSchema, StaffCreateSchema, StaffPatchSchema } from "../schemas.ts";
import { createStaff, listStaff, resetStaffPassword, updateStaff } from "../staff.ts";
import { ApiError, body } from "../util.ts";

/* ── Staff ─────────────────────────────────────────────────────────────── */

export const staffRoutes = new Hono<AppEnv>();
staffRoutes.use("*", requireAuth("admin"));
staffRoutes.get("/", async (c) => c.json(await listStaff()));
staffRoutes.post("/", async (c) => c.json(await createStaff(await body(c, StaffCreateSchema), c.get("user").id), 201));
staffRoutes.patch("/:id", async (c) => c.json(await updateStaff(c.req.param("id"), await body(c, StaffPatchSchema), c.get("user").id)));
staffRoutes.post("/:id/reset-password", async (c) => c.json(await resetStaffPassword(c.req.param("id"), c.get("user").id)));

/* ── Settlement ────────────────────────────────────────────────────────── */

export const settlementRoutes = new Hono<AppEnv>();
settlementRoutes.use("*", requireAuth("officer"));
settlementRoutes.get("/payouts", async (c) => c.json(await listPayouts(c.req.query("status"))));
settlementRoutes.get("/payouts.csv", async (c) =>
  c.body(await payoutsCsv(c.req.query("status") ?? "PENDING"), 200, {
    "content-type": "text/csv; charset=utf-8",
    "content-disposition": `attachment; filename="skyscore-payouts-${businessDate()}.csv"`,
  }),
);
settlementRoutes.post("/payouts/:id", async (c) => {
  const b = await body(c, PayoutSettleSchema);
  return c.json(await settlePayout(c.req.param("id"), b.outcome, b.bankReference, b.note, c.get("user").id));
});

/* ── Daily run (Vercel Cron) ───────────────────────────────────────────── */

const sameSecret = (given: string) => {
  const a = Buffer.from(given);
  const b = Buffer.from(config.cronSecret);
  return a.length === b.length && timingSafeEqual(a, b);
};

export const cronRoutes = new Hono<AppEnv>();
cronRoutes.get("/daily", async (c) => {
  if (!config.cronSecret) throw new ApiError(503, "CRON_SECRET is not configured.");
  const token = (c.req.header("authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!sameSecret(token)) throw new ApiError(401, "Not allowed.");
  return c.json(await runDailyChecks(config.serverless ? 240_000 : 600_000));
});
