// The SkyScore HTTP app: /api/v1 routes, OpenAPI and Scalar docs, and the website.
import { Hono } from "hono";
import { cors } from "hono/cors";
import { HTTPException } from "hono/http-exception";
import { Scalar } from "@scalar/hono-api-reference";
import { LoanTransitionError } from "@skyscore/engine";
import type { AppEnv } from "./auth.ts";
import { openApiDoc } from "./openapi.ts";
import { refreshPolicy } from "./policy.ts";
import { cronRoutes, settlementRoutes, staffRoutes } from "./routes/admin.ts";
import { collectiveRoutes } from "./routes/collectives.ts";
import { alertRoutes, dealerRoutes, eventRoutes, meRoutes, policyRoutes, portfolioRoutes, smsRoutes } from "./routes/console.ts";
import { farmRoutes, farmerRoutes } from "./routes/farmers.ts";
import { applicationRoutes, loanRoutes, voucherRoutes } from "./routes/lending.ts";
import { publicRoutes } from "./routes/public.ts";
import { serveWeb } from "./static.ts";
import { ApiError } from "./util.ts";

export function createApp() {
  const app = new Hono<AppEnv>();

  app.use(
    "/api/*",
    cors({
      origin: (origin) => origin ?? "*",
      allowHeaders: ["Authorization", "Content-Type", "Last-Event-ID"],
      allowMethods: ["GET", "POST", "PATCH", "OPTIONS"],
      maxAge: 600,
    }),
  );
  app.use("*", async (c, next) => {
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  });
  // Pick up credit-policy changes made on another instance (at most one read a minute).
  app.use("/api/*", async (_c, next) => {
    await refreshPolicy().catch(() => {});
    await next();
  });

  const v1 = "/api/v1";
  app.route(v1, publicRoutes);
  app.route(`${v1}/me`, meRoutes);
  app.route(`${v1}/collectives`, collectiveRoutes);
  app.route(`${v1}/farmers`, farmerRoutes);
  app.route(`${v1}/farms`, farmRoutes);
  app.route(`${v1}/applications`, applicationRoutes);
  app.route(`${v1}/loans`, loanRoutes);
  app.route(`${v1}/vouchers`, voucherRoutes);
  app.route(`${v1}/dealers`, dealerRoutes);
  app.route(`${v1}/portfolio`, portfolioRoutes);
  app.route(`${v1}/alerts`, alertRoutes);
  app.route(`${v1}/sms`, smsRoutes);
  app.route(`${v1}/events`, eventRoutes);
  app.route(`${v1}/policy`, policyRoutes);
  app.route(`${v1}/staff`, staffRoutes);
  app.route(`${v1}/settlement`, settlementRoutes);
  app.route(`${v1}/cron`, cronRoutes);

  app.get("/openapi.json", (c) => c.json(openApiDoc()));
  app.get("/docs", Scalar({ url: "/openapi.json", pageTitle: "SkyScore API" }));

  app.all("/api/*", (c) => c.json({ error: { message: "No such endpoint." } }, 404));
  app.get("*", serveWeb);

  app.onError((err, c) => {
    if (err instanceof ApiError) return c.json({ error: { message: err.message, ...(err.details ? { details: err.details } : {}) } }, err.status);
    if (err instanceof LoanTransitionError) return c.json({ error: { message: err.message } }, 409);
    if (err instanceof HTTPException) return err.getResponse();
    // Postgres unique-constraint violation: two requests raced to create the same thing.
    if ((err as { code?: string }).code === "23505") return c.json({ error: { message: "That record already exists." } }, 409);
    console.error(`[${c.req.method} ${c.req.path}]`, err);
    return c.json({ error: { message: "Something went wrong on our side. Please try again." } }, 500);
  });
  app.notFound((c) => (c.req.path.startsWith("/api/") ? c.json({ error: { message: "No such endpoint." } }, 404) : serveWeb(c)));
  return app;
}
