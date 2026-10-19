import { z } from "zod";
import { CROP_KEYS, validateFarmPolygon, type Polygon } from "@skyscore/engine";

const coord = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);

export const PolygonSchema = z
  .object({ type: z.literal("Polygon"), coordinates: z.array(z.array(coord).min(4)).min(1) })
  .superRefine((p, ctx) => {
    const r = validateFarmPolygon(p as Polygon);
    for (const problem of r.problems) ctx.addIssue({ code: "custom", message: problem });
  })
  .describe("GeoJSON Polygon of the farm boundary (longitude, latitude), closed ring.");

const thisYear = new Date().getUTCFullYear();

export const AnalysisCreateSchema = z.object({
  polygon: PolygonSchema,
  fromYear: z.number().int().min(2017).max(thisYear).optional().describe("First season to read (default 2018)"),
  fresh: z.boolean().optional().describe("Ignore stored results and read the archives again"),
});

export const AnalysisStreamSchema = AnalysisCreateSchema.extend({
  crop: z.enum(CROP_KEYS as [string, ...string[]]).optional().describe("Crop for the headline offer (offers for every crop are included)"),
});

const phone = z
  .string()
  .transform((s) => s.replace(/[^\d+]/g, ""))
  .pipe(z.string().regex(/^(\+?234|0)[789][01]\d{8}$/, "Use a Nigerian mobile number, e.g. 08031234567"))
  .transform((s) => (s.startsWith("+234") ? `0${s.slice(4)}` : s.startsWith("234") ? `0${s.slice(3)}` : s));

export const FarmerCreateSchema = z.object({
  firstName: z.string().trim().min(2).max(40),
  lastName: z.string().trim().min(2).max(40),
  phone,
  gender: z.enum(["female", "male"]).optional(),
  birthYear: z.number().int().min(1940).max(thisYear - 16).optional(),
  bvn: z.string().regex(/^\d{11}$/, "A BVN has 11 digits").optional().describe("Checked with the BVN service; only a hash and the last 4 digits are kept"),
  nin: z.string().regex(/^\d{11}$/, "A NIN has 11 digits").optional().describe("Only the last 4 digits are kept"),
  hub: z.string().max(80).optional().describe("Training hub, e.g. Zaria Youth Agripreneur Hub"),
  trained: z.boolean().optional(),
  collectiveId: z.string().min(3).optional().describe("The farmer's cooperative, association or aggregator company. Farmers apply for loans only through one."),
  memberRole: z.enum(["MEMBER", "CHAIR", "SECRETARY", "TREASURER"]).optional(),
  language: z.enum(["en", "ha", "yo", "ig", "pcm"]).optional(),
  accountNo: z.string().regex(/^\d{10}$/, "A NUBAN account number has 10 digits").optional().describe("The farmer's own bank account"),
  consent: z.literal(true, { error: "The farmer must agree to the data and BVN check (NDPA 2023)." }),
});

export const FarmCreateSchema = z.object({
  farmerId: z.string().min(3),
  name: z.string().trim().max(60).optional(),
  polygon: PolygonSchema,
  crop: z.enum(CROP_KEYS as [string, ...string[]]),
  plantingMonth: z.number().int().min(1).max(12).optional(),
  tenure: z.enum(["owned", "family", "leased", "allocated", "rented"]).optional().describe("allocated = land allocated by a community or youth programme"),
  place: z.string().max(80).optional(),
  state: z.string().max(40).optional(),
  mapMethod: z.enum(["gps", "tap"]).optional(),
});

export const ApplicationCreateSchema = z.object({
  farmId: z.string().min(3),
  seasonYear: z.number().int().min(2020).max(2100).optional().describe("This year or one of the next two; defaults to the next planting of the crop"),
  crop: z
    .enum(CROP_KEYS as [string, ...string[]])
    .optional()
    .describe("This season's crop (fields are rotated); defaults to the field's last crop"),
  plantingMonth: z.number().int().min(1).max(12).optional().describe("Defaults to the crop's usual planting month"),
  companionCrop: z
    .enum(CROP_KEYS as [string, ...string[]])
    .nullable()
    .optional()
    .describe("A legume sown between the main crop's rows (cowpea, soybean or groundnut with maize, sorghum or millet)"),
});
export const ConsentReturnSchema = z.object({ note: z.string().trim().min(3).max(300).describe("Why the form is sent back to the field agent") });

export const DecisionSchema = z.object({
  action: z.enum(["approve", "decline"]),
  note: z.string().max(400).optional(),
});

export const AcceptSchema = z.object({ otp: z.string().regex(/^\d{6}$/, "The code has 6 digits") });
export const AcceptInPersonSchema = z.object({ formRef: z.string().trim().min(3).max(60).describe("Reference number of the signed consent form") });
export const RedeemSchema = z.object({ dealerId: z.string().optional().describe("Officers redeem on behalf of a dealer") });
export const RepaySchema = z.object({
  amount: z.number().int().positive(),
  channel: z.enum(["BRANCH", "TRANSFER", "AGENT", "COLLECTIVE"]).describe("COLLECTIVE: the member's collective paying on their behalf"),
  bankReference: z.string().trim().min(3).max(80).describe("The bank's transaction or receipt reference"),
});
export const MonitorSchema = z.object({ asOf: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional() });
export const BvnSchema = z.object({ bvn: z.string().regex(/^\d{11}$/, "A BVN has 11 digits") });
export const UssdPinSchema = z.object({ pin: z.string().regex(/^\d{4}$/) });
export const SmsSwitchSchema = z.object({ on: z.boolean() });
export const PolicyPatchSchema = z
  .object({
    evidence: z.record(z.string(), z.unknown()).optional(),
    score: z.record(z.string(), z.unknown()).optional(),
    lending: z.record(z.string(), z.unknown()).optional(),
    monitor: z.record(z.string(), z.unknown()).optional(),
    crops: z.record(z.string(), z.unknown()).optional(),
    quality: z.record(z.string(), z.unknown()).optional(),
  })
  .strict();
export const UssdSchema = z.object({
  sessionId: z.string().min(1),
  serviceCode: z.string().optional(),
  phoneNumber: z.string().min(7),
  text: z.string().default(""),
});

const role = z.enum(["officer", "agent", "dealer", "admin"]);
export const StaffCreateSchema = z.object({
  email: z.email(),
  fullName: z.string().trim().min(3).max(80),
  role,
  phone: phone.optional(),
  title: z.string().trim().max(80).optional(),
  dealerId: z.string().optional().describe("Required for dealer accounts"),
});
export const StaffPatchSchema = z
  .object({
    fullName: z.string().trim().min(3).max(80),
    phone: phone.nullable(),
    title: z.string().trim().max(80).nullable(),
    role,
    dealerId: z.string().nullable(),
    active: z.boolean(),
  })
  .partial();

export const DealerCreateSchema = z.object({
  name: z.string().trim().min(2).max(80),
  owner: z.string().trim().max(80).optional(),
  phone: phone.optional(),
  address: z.string().trim().max(160).optional(),
  state: z.string().trim().max(40).optional(),
  lng: z.number().min(2.4).max(14.9).optional(),
  lat: z.number().min(3.9).max(14.1).optional(),
  bankName: z.string().trim().max(60).optional(),
  accountNo: z.string().regex(/^\d{10}$/, "A NUBAN account number has 10 digits").optional(),
  accountName: z.string().trim().max(80).optional(),
});
export const DealerPatchSchema = DealerCreateSchema.partial().extend({ active: z.boolean().optional() });

/* ── Collectives and land evidence ─────────────────────────────────────── */

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-10-19");
const text = (max: number) => z.string().trim().min(2).max(max);
const optional = (s: z.ZodString) => s.nullable().optional();

export const CollectiveCreateSchema = z.object({
  name: text(100),
  kind: z.enum(["COOPERATIVE", "ASSOCIATION", "COMPANY"]).describe("Cooperative society, farmers' association or aggregator company"),
  registrar: optional(text(100)).describe("Who registered it, e.g. Kaduna State Department of Cooperatives, or the Corporate Affairs Commission"),
  regNo: optional(text(60)).describe("Registration number on its certificate"),
  registeredOn: isoDate.nullable().optional(),
  cvn: optional(text(40)).describe("Cooperative Verification Number from the National Cooperative Smart Registry, where issued"),
  membersDeclared: z.number().int().min(1).max(100_000).nullable().optional().describe("Members on its register"),
  state: text(40),
  lga: optional(text(60)),
  address: optional(text(160)),
  chairName: optional(text(80)).describe("Chair, or managing director of a company"),
  chairPhone: phone.nullable().optional(),
  secretaryName: optional(text(80)),
  secretaryPhone: phone.nullable().optional(),
  bankName: optional(text(60)),
  accountNo: z.string().regex(/^\d{10}$/, "A NUBAN account number has 10 digits").nullable().optional(),
  accountName: optional(text(100)),
  offtaker: optional(text(100)).describe("The processor or aggregator that buys the members' harvest"),
});
export const CollectivePatchSchema = CollectiveCreateSchema.partial();
export const CollectiveStatusSchema = z.object({ note: z.string().trim().max(300).optional() });
export const MembershipSchema = z.object({
  collectiveId: z.string().min(3).nullable().describe("null takes the farmer out of their collective"),
  role: z.enum(["MEMBER", "CHAIR", "SECRETARY", "TREASURER"]).optional(),
});

export const LandCaptureSchema = z.object({
  tenure: z
    .enum(["CERTIFICATE_OF_OCCUPANCY", "CUSTOMARY_RIGHT", "ALLOCATION_LETTER", "FAMILY_LAND", "LEASE", "COLLECTIVE_LAND"])
    .describe("Certificate of Occupancy (state), customary right of occupancy (local government), village or district head's allocation, family land, lease or rent, or the collective's own land"),
  documentRef: z.string().trim().max(80).optional().describe("Number on the document; required for a Certificate of Occupancy or a customary right"),
  issuedBy: text(120).describe("Who issued or allocated it, e.g. Kachia Local Government, the Village Head of Kurmin Musa, the family head, the landlord"),
  issuedOn: isoDate.optional(),
  validUntil: isoDate.optional().describe("When a lease or rental ends; required for a lease"),
  holderName: text(80).describe("The name on the document"),
  holderRelation: z.string().trim().max(60).optional().describe("Who the holder is to the farmer, when it isn't the farmer"),
  holderConsent: z.boolean().optional().describe("The holder agreed in writing to the farmer using the field for the loan"),
  attestedBy: text(80).describe("The collective's chair or secretary, confirming this member farms this field"),
  boundaryWitness: text(80).describe("The neighbour or village head who walked the boundary with the agent"),
});
export const LandCheckSchema = z.object({
  outcome: z.enum(["VERIFIED", "REJECTED"]),
  note: z.string().trim().max(300).optional().describe("Required when rejecting: what the agent must put right"),
});

export const PayoutSettleSchema = z.object({
  outcome: z.enum(["SETTLED", "FAILED"]),
  bankReference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
});
