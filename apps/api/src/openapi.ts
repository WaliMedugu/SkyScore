// OpenAPI 3.1 description of every /api/v1 endpoint. Request bodies come straight from the Zod schemas
// the handlers validate with, so the docs can't drift from the code (a test checks every route is listed).
import { z, type ZodType } from "zod";
import type { Role } from "./auth.ts";
import { VERSION } from "./routes/public.ts";
import {
  AcceptInPersonSchema,
  AcceptSchema,
  AnalysisCreateSchema,
  AnalysisStreamSchema,
  ApplicationCreateSchema,
  ConsentReturnSchema,
  BvnSchema,
  CollectiveCreateSchema,
  CollectivePatchSchema,
  CollectiveStatusSchema,
  DealerCreateSchema,
  DealerPatchSchema,
  DecisionSchema,
  FarmCreateSchema,
  FarmerCreateSchema,
  LandCaptureSchema,
  LandCheckSchema,
  MembershipSchema,
  MonitorSchema,
  PayoutSettleSchema,
  PolicyPatchSchema,
  RedeemSchema,
  RepaySchema,
  StaffCreateSchema,
  StaffPatchSchema,
  SmsSwitchSchema,
  UssdPinSchema,
  UssdSchema,
} from "./schemas.ts";

type Method = "get" | "post" | "patch";
interface Op {
  method: Method;
  path: string;
  tag: string;
  summary: string;
  description?: string;
  /** undefined = public; [] = any signed-in user. */
  roles?: Role[];
  body?: ZodType;
  query?: [name: string, description: string][];
  ok?: number;
  produces?: string;
}

const AGENT_OFFICER: Role[] = ["agent", "officer"];
const STREAM_EVENTS = "Events: `progress`, `observation` (one per photo read), `partial` (season verdicts so far), `done` {analysisId} or `error`, and `ping` while working.";

export const OPS: Op[] = [
  // System
  { method: "get", path: "/api/v1/health", tag: "System", summary: "Health check, including the database connection" },
  { method: "get", path: "/api/v1/meta", tag: "System", summary: "Business date, score bands, pricing, crops and input packages" },
  { method: "get", path: "/api/v1/stats", tag: "System", summary: "Aggregate figures for the public site (no personal data)" },

  // Account
  { method: "get", path: "/api/v1/me", tag: "Account", summary: "The signed-in staff member (and their shop, for dealers)", roles: [] },
  { method: "post", path: "/api/v1/me/password-changed", tag: "Account", summary: "Clear the must-change-password flag after a password change", roles: [] },

  // Satellite
  {
    method: "post",
    path: "/api/v1/analyses",
    tag: "Satellite",
    summary: "Analyse any field from space",
    body: AnalysisCreateSchema,
    ok: 202,
    description:
      "Starts reading 6–8 years of Sentinel-2 photos, Sentinel-1 radar, land-cover maps and rainfall for the polygon, and returns a job to stream. A field analysed in the last week is replayed from the stored result; new fields are read live from the Microsoft Planetary Computer (20 per hour per address).",
  },
  {
    method: "get",
    path: "/api/v1/analyses/:id",
    tag: "Satellite",
    summary: "Seasons, SkyScore, offer and chart data for a finished analysis",
    query: [
      ["crop", "maize | rice | sorghum | soybean | millet | groundnut | cowpea"],
      ["plantingMonth", "1–12"],
      ["seasonYear", "Loan season year"],
      ["asOf", "Judge history as at this date (YYYY-MM-DD)"],
    ],
    description: "Public explorer results are scored for a typical applicant (BVN-verified, trained, member of a verified collective, first loan).",
  },
  {
    method: "get",
    path: "/api/v1/analyses/:id/land",
    tag: "Satellite",
    summary: "Land check of an analysed plot: land use each year, building, floods and competing claims",
    description:
      "For land-backed lending (SME, mortgage, construction). Reads the plot's yearly Impact Observatory land-cover maps (2017 on), its season record (farming and standing water) and the share of it inside fields already registered. It reports evidence for an officer; it makes no decision.",
  },
  {
    method: "post",
    path: "/api/v1/analyses/stream",
    tag: "Satellite",
    summary: "Analyse a field in one streamed request (server-sent events)",
    body: AnalysisStreamSchema,
    produces: "text/event-stream",
    description: `${STREAM_EVENTS} Ends with a \`result\` event: the scored analysis and an offer for every crop.`,
  },
  { method: "get", path: "/api/v1/jobs/:id", tag: "Satellite", summary: "Job status and latest partial result" },
  {
    method: "get",
    path: "/api/v1/jobs/:id/events",
    tag: "Satellite",
    summary: "Live stream of a job (server-sent events)",
    produces: "text/event-stream",
    query: [["after", "Resume after this event number (or send Last-Event-ID)"]],
    description: STREAM_EVENTS,
  },
  {
    method: "get",
    path: "/api/v1/scenes/:sceneId/image",
    tag: "Satellite",
    summary: "Time-lapse frame as PNG",
    produces: "image/png",
    query: [
      ["bbox", "minLng,minLat,maxLng,maxLat"],
      ["kind", "rgb (true colour) or ndvi (greenness)"],
    ],
    description: "Rendered once at 256 × 256 px and cached for every server instance; clients scale it.",
  },

  // Collectives
  {
    method: "get",
    path: "/api/v1/collectives",
    tag: "Collectives",
    summary: "Cooperatives, farmers' associations and aggregator companies, with their book",
    roles: AGENT_OFFICER,
    description: "Farmers borrow only through a collective. Each row carries its members, open loans, what they owe, members in arrears and land evidence waiting to be checked.",
  },
  {
    method: "post",
    path: "/api/v1/collectives",
    tag: "Collectives",
    summary: "Register a collective",
    roles: AGENT_OFFICER,
    body: CollectiveCreateSchema,
    ok: 201,
    description: "Starts as PENDING. Its members can apply and be scored, but no loan opens until an officer verifies its registration.",
  },
  { method: "get", path: "/api/v1/collectives/:id", tag: "Collectives", summary: "Collective with registration, executives, book, members and history", roles: AGENT_OFFICER },
  {
    method: "patch",
    path: "/api/v1/collectives/:id",
    tag: "Collectives",
    summary: "Update a collective's details",
    roles: AGENT_OFFICER,
    body: CollectivePatchSchema,
    description: "Changing the name, kind, registrar, registration number, date or CVN of a verified collective returns it to PENDING for an officer to check again.",
  },
  {
    method: "post",
    path: "/api/v1/collectives/:id/verify",
    tag: "Collectives",
    summary: "Verify a collective's registration (or reinstate a suspended one)",
    roles: ["officer"],
    body: CollectiveStatusSchema,
    description: "Needs the registrar, the registration number, a chair or secretary and, for a cooperative, its membership. Whoever registered the collective can't verify it.",
  },
  { method: "post", path: "/api/v1/collectives/:id/suspend", tag: "Collectives", summary: "Suspend a collective: its members can't apply until it is reinstated", roles: ["officer"], body: CollectiveStatusSchema },

  // Farmers & fields
  {
    method: "get",
    path: "/api/v1/farmers",
    tag: "Farmers",
    summary: "List or search farmers",
    roles: AGENT_OFFICER,
    query: [
      ["q", "Name, phone, hub, collective or id"],
      ["collectiveId", "Members of one collective, or none for farmers not in one"],
      ["limit", "1–200"],
      ["offset", "Skip"],
    ],
  },
  {
    method: "post",
    path: "/api/v1/farmers",
    tag: "Farmers",
    summary: "Register a farmer (with NDPA consent)",
    roles: AGENT_OFFICER,
    body: FarmerCreateSchema,
    ok: 201,
    description: "A BVN given here is checked with the BVN service when it is configured. Only a keyed hash and the last 4 digits are kept.",
  },
  { method: "get", path: "/api/v1/farmers/:id", tag: "Farmers", summary: "Farmer with fields, applications, loans and SMS log", roles: AGENT_OFFICER },
  {
    method: "post",
    path: "/api/v1/farmers/:id/collective",
    tag: "Farmers",
    summary: "Put a farmer in a collective, change their role, or take them out",
    roles: AGENT_OFFICER,
    body: MembershipSchema,
    description: "A farmer belongs to one collective at a time and can't move while a loan through their collective is open. Moving clears their fields' land attestations, which the new collective gives again.",
  },
  { method: "post", path: "/api/v1/farmers/:id/verify-bvn", tag: "Farmers", summary: "Check the farmer's BVN against their name", roles: AGENT_OFFICER, body: BvnSchema },
  { method: "post", path: "/api/v1/farmers/:id/ussd-pin", tag: "Farmers", summary: "Set the farmer's 4-digit USSD PIN", roles: AGENT_OFFICER, body: UssdPinSchema },
  { method: "post", path: "/api/v1/farmers/:id/sms", tag: "Farmers", summary: "Switch SMS on or off for a farmer", roles: AGENT_OFFICER, body: SmsSwitchSchema },
  { method: "get", path: "/api/v1/farms", tag: "Fields", summary: "List fields", roles: AGENT_OFFICER, query: [["farmerId", "Only this farmer's fields"], ["limit", "1–500"]] },
  {
    method: "post",
    path: "/api/v1/farms",
    tag: "Fields",
    summary: "Register a field boundary",
    roles: AGENT_OFFICER,
    body: FarmCreateSchema,
    ok: 201,
    description:
      "Measures the land the boundary shares with every registered field nearby. Sharing more than the policy allows (10% of the smaller field by default) is refused; when the other field belongs to another farmer, officers get a LAND_CLAIM alert.",
  },
  { method: "get", path: "/api/v1/farms/:id", tag: "Fields", summary: "One field", roles: AGENT_OFFICER },
  { method: "get", path: "/api/v1/farms/:id/analysis", tag: "Fields", summary: "The field's satellite story, scored for its farmer", roles: AGENT_OFFICER, query: [["asOf", "YYYY-MM-DD (default: the season's decision date)"]] },
  { method: "post", path: "/api/v1/farms/:id/analyse", tag: "Fields", summary: "Re-run the field's satellite analysis", roles: AGENT_OFFICER, query: [["fresh", "1 to read the archives again"]] },
  { method: "get", path: "/api/v1/farms/:id/land", tag: "Fields", summary: "The field's land evidence, newest first", roles: AGENT_OFFICER },
  {
    method: "post",
    path: "/api/v1/farms/:id/land",
    tag: "Fields",
    summary: "Record the field's land evidence",
    roles: AGENT_OFFICER,
    body: LandCaptureSchema,
    ok: 201,
    description:
      "The document that shows the member may farm the field, the collective chair's or secretary's attestation and the boundary witness. When the name on the document isn't the farmer's, that person's written consent is required. Replaces earlier evidence and raises a LAND alert for an officer.",
  },
  {
    method: "post",
    path: "/api/v1/farms/:id/land/check",
    tag: "Fields",
    summary: "Verify or reject the field's land evidence",
    roles: ["officer"],
    body: LandCheckSchema,
    description: "Whoever captured the evidence can't check it. No loan opens on a field until its land evidence is verified.",
  },

  // Applications
  { method: "get", path: "/api/v1/applications", tag: "Applications", summary: "List applications", roles: AGENT_OFFICER, query: [["status", "ANALYZING | APPROVED | REVIEW | DECLINED | ACCEPTED | ERROR"], ["season", "Season year"]] },
  {
    method: "post",
    path: "/api/v1/applications",
    tag: "Applications",
    summary: "Apply for an input loan on a registered field",
    roles: AGENT_OFFICER,
    body: ApplicationCreateSchema,
    ok: 201,
    description:
      "The farmer's collective applies for them: refused when the farmer isn't in a collective, the collective is suspended, or any of its members is in arrears. Scored automatically when the analysis finishes: APPROVED, REVIEW (an officer decides) or DECLINED (including ghost farms).",
  },
  {
    method: "post",
    path: "/api/v1/applications/stream",
    tag: "Applications",
    summary: "Apply and stream the satellite analysis (server-sent events)",
    roles: AGENT_OFFICER,
    body: ApplicationCreateSchema,
    produces: "text/event-stream",
    description: `${STREAM_EVENTS} Ends with an \`application\` event: the scored application.`,
  },
  {
    method: "get",
    path: "/api/v1/applications/:id",
    tag: "Applications",
    summary: "Application with assessment, history and what must hold before the loan opens",
    roles: AGENT_OFFICER,
    description: "`readiness` lists the checks a loan needs before it opens: the collective verified and without arrears, within its limit, the land evidence verified, and any lease running past the due date.",
  },
  { method: "post", path: "/api/v1/applications/:id/decision", tag: "Applications", summary: "Officer approves or declines", roles: ["officer"], body: DecisionSchema },
  { method: "post", path: "/api/v1/applications/:id/otp", tag: "Applications", summary: "Text the farmer a one-time consent code", roles: AGENT_OFFICER, description: "Returns 503 when no SMS provider is configured." },
  { method: "post", path: "/api/v1/applications/:id/accept", tag: "Applications", summary: "Accept the offer with the farmer's code: creates the loan and vouchers", roles: AGENT_OFFICER, body: AcceptSchema, ok: 201 },
  {
    method: "post",
    path: "/api/v1/applications/:id/accept-in-person",
    tag: "Applications",
    summary: "Accept with a signed paper consent form",
    roles: ["officer"],
    body: AcceptInPersonSchema,
    ok: 201,
  },
  {
    method: "post",
    path: "/api/v1/applications/:id/consent-form",
    tag: "Applications",
    summary: "Capture a signed paper consent form",
    roles: AGENT_OFFICER,
    body: AcceptInPersonSchema,
    description: "From a loan officer the loan opens at once (201). From a field agent the form waits for an officer to confirm it (202): whoever captures consent can't also open the loan.",
  },
  { method: "post", path: "/api/v1/applications/:id/consent-form/return", tag: "Applications", summary: "Send a consent form back to the field agent", roles: ["officer"], body: ConsentReturnSchema },
  { method: "post", path: "/api/v1/applications/:id/rescore", tag: "Applications", summary: "Re-score with the current policy (or retry a failed analysis)", roles: ["officer"] },

  // Loans
  { method: "get", path: "/api/v1/loans", tag: "Loans", summary: "List loans", roles: AGENT_OFFICER, query: [["state", "Loan state"], ["health", "HEALTHY | WATCH | STRESS | FLOOD | NO_DATA"], ["season", "Season year"], ["farmerId", "Farmer"]] },
  { method: "get", path: "/api/v1/loans/:id", tag: "Loans", summary: "Loan with ledger, vouchers, repayments, payouts, alerts and the season chart", roles: AGENT_OFFICER },
  { method: "post", path: "/api/v1/loans/:id/monitor", tag: "Loans", summary: "Check the crop from space now (or as at a date)", roles: AGENT_OFFICER, body: MonitorSchema },
  {
    method: "post",
    path: "/api/v1/loans/:id/repayments",
    tag: "Loans",
    summary: "Record money received for a loan, with the bank's reference",
    roles: ["officer"],
    body: RepaySchema,
    ok: 201,
  },

  // Vouchers & dealers
  { method: "get", path: "/api/v1/vouchers", tag: "Vouchers", summary: "List vouchers (dealers see their own redemptions)", roles: ["dealer", "agent", "officer"], query: [["status", "ISSUED | HELD | REDEEMED | EXPIRED"], ["dealerId", "Dealer"]] },
  { method: "get", path: "/api/v1/vouchers/:code", tag: "Vouchers", summary: "Look up a voucher by code", roles: ["dealer", "agent", "officer"] },
  {
    method: "post",
    path: "/api/v1/vouchers/:code/redeem",
    tag: "Vouchers",
    summary: "Hand over the inputs: draws the loan and instructs the bank to pay the dealer",
    roles: ["dealer", "officer"],
    body: RedeemSchema,
  },
  { method: "get", path: "/api/v1/dealers", tag: "Dealers", summary: "Agro-dealers with redemptions and pending payments", roles: AGENT_OFFICER },
  { method: "post", path: "/api/v1/dealers", tag: "Dealers", summary: "Register an agro-dealer", roles: ["officer"], body: DealerCreateSchema, ok: 201 },
  { method: "get", path: "/api/v1/dealers/:id", tag: "Dealers", summary: "One dealer with redeemed vouchers and payments", roles: ["dealer", "agent", "officer"] },
  { method: "patch", path: "/api/v1/dealers/:id", tag: "Dealers", summary: "Update a dealer (bank details, status)", roles: ["officer"], body: DealerPatchSchema },

  // Settlement
  { method: "get", path: "/api/v1/settlement/payouts", tag: "Settlement", summary: "Payment instructions for the bank", roles: ["officer"], query: [["status", "PENDING | SETTLED | FAILED"]] },
  { method: "get", path: "/api/v1/settlement/payouts.csv", tag: "Settlement", summary: "Payment instructions as CSV", roles: ["officer"], produces: "text/csv", query: [["status", "Default PENDING"]] },
  { method: "post", path: "/api/v1/settlement/payouts/:id", tag: "Settlement", summary: "Mark a payment settled (with the bank reference) or failed", roles: ["officer"], body: PayoutSettleSchema },

  // Portfolio
  { method: "get", path: "/api/v1/portfolio/summary", tag: "Portfolio", summary: "Book totals, health, repayment rate and settlement queue", roles: AGENT_OFFICER },
  { method: "get", path: "/api/v1/portfolio/map", tag: "Portfolio", summary: "Every field as GeoJSON with its status colour", roles: AGENT_OFFICER },
  {
    method: "get",
    path: "/api/v1/portfolio/returning",
    tag: "Portfolio",
    summary: "Farmers whose last loan has closed: next season and next limit",
    roles: AGENT_OFFICER,
    description: "Status READY (can apply), APPLIED (next season's application exists) or OWES (a defaulted loan must be repaid first).",
  },
  { method: "get", path: "/api/v1/alerts", tag: "Portfolio", summary: "Alerts from monitoring and farmer callback requests", roles: AGENT_OFFICER, query: [["status", "OPEN | ACKNOWLEDGED | RESOLVED"]] },
  { method: "post", path: "/api/v1/alerts/:id/ack", tag: "Portfolio", summary: "Acknowledge an alert", roles: AGENT_OFFICER },
  { method: "get", path: "/api/v1/sms", tag: "Portfolio", summary: "SMS log with delivery status (one-time codes masked)", roles: AGENT_OFFICER, query: [["phone", "Only this number"], ["limit", "Up to 500"]] },
  { method: "get", path: "/api/v1/events", tag: "Portfolio", summary: "Activity and audit log", roles: AGENT_OFFICER, query: [["entity", "farmer | farm | application | loan | dealer | staff | system"], ["entityId", "Id"], ["limit", "Up to 500"]] },

  // Policy
  { method: "get", path: "/api/v1/policy", tag: "Policy", summary: "The live credit policy", roles: [] },
  { method: "get", path: "/api/v1/policy/versions", tag: "Policy", summary: "Policy version history", roles: ["officer"] },
  { method: "patch", path: "/api/v1/policy", tag: "Policy", summary: "Change part of the credit policy (validated, versioned)", roles: ["officer"], body: PolicyPatchSchema },
  { method: "post", path: "/api/v1/policy/reset", tag: "Policy", summary: "Return to the calibrated defaults (as a new version)", roles: ["officer"] },

  // Staff
  { method: "get", path: "/api/v1/staff", tag: "Staff", summary: "Staff accounts", roles: ["admin"] },
  { method: "post", path: "/api/v1/staff", tag: "Staff", summary: "Create a staff account (returns a one-time password once)", roles: ["admin"], body: StaffCreateSchema, ok: 201 },
  { method: "patch", path: "/api/v1/staff/:id", tag: "Staff", summary: "Change a staff member's details, role or status", roles: ["admin"], body: StaffPatchSchema },
  { method: "post", path: "/api/v1/staff/:id/reset-password", tag: "Staff", summary: "Issue a new one-time password", roles: ["admin"] },

  // Operations
  {
    method: "get",
    path: "/api/v1/cron/daily",
    tag: "Operations",
    summary: "Daily run: monitor open loans from space, mark overdue loans and expire uncollected vouchers",
    description: "Called by Vercel Cron with `Authorization: Bearer <CRON_SECRET>`.",
  },

  // USSD
  {
    method: "post",
    path: "/api/v1/ussd",
    tag: "USSD",
    summary: "USSD callback (Africa's Talking format)",
    body: UssdSchema,
    produces: "text/plain",
    description: "Form or JSON: sessionId, serviceCode, phoneNumber, text (choices joined by *). Replies `CON …` to continue or `END …`.",
  },
];

function schemaOf(s: ZodType) {
  const { $schema: _drop, ...rest } = z.toJSONSchema(s, { io: "input", unrepresentable: "any" }) as Record<string, unknown>;
  return rest;
}

const ERR = (description: string) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });

export function openApiDoc() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const op of OPS) {
    const p = op.path.replace(/:(\w+)/g, "{$1}");
    const params = [
      ...[...op.path.matchAll(/:(\w+)/g)].map((m) => ({ name: m[1], in: "path", required: true, schema: { type: "string" } })),
      ...(op.query ?? []).map(([name, description]) => ({ name, in: "query", required: false, description, schema: { type: "string" } })),
    ];
    const ok = op.ok ?? 200;
    const responses: Record<string, unknown> = {
      [ok]: { description: ok === 202 ? "Accepted: work continues in the background" : ok === 201 ? "Created" : "OK", content: { [op.produces ?? "application/json"]: {} } },
    };
    if (op.body) responses["422"] = ERR("Invalid fields (details list each problem)");
    if (op.roles) {
      responses["401"] = ERR("Not signed in or session expired");
      responses["403"] = ERR(op.roles.length ? `Only ${op.roles.join(", ")} (or admin)` : "No active staff profile");
    }
    if (p.includes("{")) responses["404"] = ERR("Not found");
    paths[p] ??= {};
    paths[p][op.method] = {
      tags: [op.tag],
      summary: op.summary,
      ...(op.description ? { description: op.description } : {}),
      ...(op.roles ? { security: [{ bearer: [] }], "x-roles": op.roles.length ? op.roles : ["any signed-in staff member"] } : { security: [] }),
      ...(params.length ? { parameters: params } : {}),
      ...(op.body ? { requestBody: { required: true, content: { "application/json": { schema: schemaOf(op.body) } } } } : {}),
      responses,
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "SkyScore API",
      version: VERSION,
      description:
        "Satellite-based credit scoring and input lending for smallholder farmers. SkyScore reads a field's Sentinel-2 and Sentinel-1 history to confirm it is farmed, scores the applicant, lends inputs as agro-dealer vouchers and monitors the crop through the season.\n\nStaff sign in with Supabase Auth (email and password); send the session's access token as `Authorization: Bearer <token>`. Accounts are created by an administrator.",
    },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      schemas: {
        Error: {
          type: "object",
          properties: {
            error: {
              type: "object",
              properties: {
                message: { type: "string" },
                details: { type: "array", items: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } } } },
              },
              required: ["message"],
            },
          },
        },
      },
    },
    tags: [...new Set(OPS.map((o) => o.tag))].map((name) => ({ name })),
    paths,
  };
}
