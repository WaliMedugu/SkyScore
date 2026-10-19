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
  cooperative: z.string().max(80).optional(),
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
  channel: z.enum(["BRANCH", "TRANSFER", "AGENT"]),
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

export const PayoutSettleSchema = z.object({
  outcome: z.enum(["SETTLED", "FAILED"]),
  bankReference: z.string().trim().max(80).optional(),
  note: z.string().trim().max(300).optional(),
});
