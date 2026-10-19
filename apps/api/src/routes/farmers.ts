// Farmers, their collectives and their fields (field agents and loan officers).
import { Hono } from "hono";
import { areaHa, bbox, centroid, overlapHa, polygonKey, round, type CropKey, type Polygon } from "@skyscore/engine";
import { analysisDto, startAnalysis } from "../analysis.ts";
import { requireAuth, requireRole, type AppEnv } from "../auth.ts";
import { captureLand, checkLand, getCollective, landHistory, setMembership, type CollectiveRow } from "../collectives.ts";
import { config } from "../config.ts";
import { all, businessDate, json, logEvent, now, one, run, tx } from "../db.ts";
import { decisionDate, getFarm, getFarmer, setUssdPin } from "../lending.ts";
import { getPolicy } from "../policy.ts";
import { bvnChecker, bvnHash } from "../providers/bvn.ts";
import { sendSms, smsFor } from "../providers/sms.ts";
import { BvnSchema, FarmCreateSchema, FarmerCreateSchema, LandCaptureSchema, LandCheckSchema, MembershipSchema, SmsSwitchSchema, UssdPinSchema } from "../schemas.ts";
import { ApiError, body, conflict, id, notFound } from "../util.ts";
import {
  applicationDtos,
  collectivesOf,
  farmDto,
  farmDtos,
  farmerDto,
  farmerProfile,
  loanDtos,
  type ApplicationRow,
  type FarmRow,
  type FarmerRow,
  type LoanRow,
} from "../views.ts";

const intParam = (v: string | undefined, lo: number, hi: number, dflt: number) => {
  const n = Number(v);
  return Number.isInteger(n) ? Math.min(hi, Math.max(lo, n)) : dflt;
};

/** A farmer as the API returns them, with their collective. */
async function farmerOut(f: FarmerRow) {
  const c = f.collective_id ? await one<CollectiveRow>("SELECT * FROM collectives WHERE id = ?", f.collective_id) : null;
  return farmerDto(f, c);
}

/* ── Farmers ───────────────────────────────────────────────────────────── */

export const farmerRoutes = new Hono<AppEnv>();
farmerRoutes.use("*", requireAuth("agent", "officer"));

farmerRoutes.get("/", async (c) => {
  const q = (c.req.query("q") ?? "").trim();
  const collectiveId = c.req.query("collectiveId");
  const limit = intParam(c.req.query("limit"), 1, 200, 50);
  const offset = intParam(c.req.query("offset"), 0, 1_000_000, 0);
  const digits = q.replace(/\D/g, "");
  const where: string[] = [];
  const params: unknown[] = [];
  if (q) {
    where.push("((first_name || ' ' || last_name) ILIKE ? OR phone LIKE ? OR id = ? OR hub ILIKE ? OR collective_id IN (SELECT id FROM collectives WHERE name ILIKE ?))");
    params.push(`%${q}%`, digits ? `%${digits}%` : "-", q, `%${q}%`, `%${q}%`);
  }
  if (collectiveId === "none") where.push("collective_id IS NULL");
  else if (collectiveId) {
    where.push("collective_id = ?");
    params.push(collectiveId);
  }
  const w = where.length ? `WHERE ${where.join(" AND ")}` : "";
  const [rows, total] = await Promise.all([
    all<FarmerRow>(`SELECT * FROM farmers ${w} ORDER BY created_at DESC LIMIT ? OFFSET ?`, ...params, limit, offset),
    one<{ n: number }>(`SELECT COUNT(*)::int n FROM farmers ${w}`, ...params),
  ]);
  const ids = JSON.stringify(rows.map((r) => r.id));
  const [farms, loans, collectives] = rows.length
    ? await Promise.all([
        all<{ farmer_id: string; n: number; ha: number }>(
          "SELECT farmer_id, COUNT(*)::int n, COALESCE(SUM(area_ha),0)::float8 ha FROM farms WHERE farmer_id IN (SELECT jsonb_array_elements_text(?::jsonb)) GROUP BY farmer_id",
          ids,
        ),
        all<{ farmer_id: string; id: string; state: string; health: string }>(
          "SELECT DISTINCT ON (farmer_id) farmer_id, id, state, health FROM loans WHERE farmer_id IN (SELECT jsonb_array_elements_text(?::jsonb)) ORDER BY farmer_id, created_at DESC",
          ids,
        ),
        collectivesOf(rows.map((r) => r.collective_id)),
      ])
    : [[], [], new Map<string, CollectiveRow>()];
  const farmsBy = new Map(farms.map((f) => [f.farmer_id, f]));
  const loanBy = new Map(loans.map((l) => [l.farmer_id, l]));
  return c.json({
    total: total?.n ?? 0,
    items: rows.map((r) => {
      const l = loanBy.get(r.id);
      return {
        ...farmerDto(r, r.collective_id ? collectives.get(r.collective_id) : null),
        farms: farmsBy.get(r.id)?.n ?? 0,
        hectares: round(farmsBy.get(r.id)?.ha ?? 0, 2),
        latestLoan: l ? { id: l.id, state: l.state, health: l.health } : null,
      };
    }),
  });
});

/** Check a BVN with the provider; the number itself is not kept. */
async function checkBvn(bvn: string, firstName: string, lastName: string, farmerId: string | null) {
  const hash = bvnHash(bvn);
  const taken = await one<{ id: string }>("SELECT id FROM farmers WHERE bvn_hash = ?", hash);
  if (taken && taken.id !== farmerId) throw conflict("This BVN is already registered to another farmer.");
  const r = await bvnChecker().validate(bvn, firstName, lastName);
  return { ...r, hash, last4: bvn.slice(-4) };
}

farmerRoutes.post("/", async (c) => {
  const b = await body(c, FarmerCreateSchema);
  const user = c.get("user");
  if (await one("SELECT 1 FROM farmers WHERE phone = ?", b.phone)) throw conflict("A farmer with this phone number is already registered.");
  const collective = b.collectiveId ? await getCollective(b.collectiveId) : null;
  if (collective?.status === "SUSPENDED") throw conflict(`${collective.name} is suspended, so it can't take new members.`);
  // A BVN is checked at registration when the BVN service is available; otherwise it is verified later.
  let bvn: Awaited<ReturnType<typeof checkBvn>> | null = null;
  let bvnNote: string | null = null;
  if (b.bvn) {
    try {
      bvn = await checkBvn(b.bvn, b.firstName, b.lastName, null);
    } catch (e) {
      if (!(e instanceof ApiError) || e.status !== 503) throw e;
      bvnNote = e.message;
    }
  }
  const fid = id("frm");
  const at = now();
  await tx(async () => {
    await run(
      `INSERT INTO farmers(id, first_name, last_name, phone, gender, birth_year, bvn_hash, bvn_last4, bvn_verified, bvn_checked_at, bvn_provider,
         nin_last4, hub, trained, collective_id, member_role, joined_at, language, account_no, consent_at, created_by, created_at)
       VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      fid,
      b.firstName,
      b.lastName,
      b.phone,
      b.gender ?? null,
      b.birthYear ?? null,
      bvn?.verified ? bvn.hash : null,
      bvn?.verified ? bvn.last4 : null,
      bvn?.verified ?? false,
      bvn ? at : null,
      bvn?.provider ?? null,
      b.nin ? b.nin.slice(-4) : null,
      b.hub ?? null,
      b.trained ?? false,
      collective?.id ?? null,
      collective ? (b.memberRole ?? "MEMBER") : "MEMBER",
      collective ? businessDate() : null,
      b.language ?? "en",
      b.accountNo ?? null,
      at,
      user.id,
      at,
    );
    await logEvent(
      "farmer",
      fid,
      "REGISTERED",
      `${b.firstName} ${b.lastName} registered${collective ? ` as a member of ${collective.name}` : ""}${b.hub ? ` at ${b.hub}` : ""}; consent recorded.`,
      user.id,
      { bvn: bvn?.verified ?? null },
    );
    if (collective) await logEvent("collective", collective.id, "MEMBER_JOINED", `${b.firstName} ${b.lastName} joined as ${(b.memberRole ?? "MEMBER").toLowerCase()}.`, user.id);
    await sendSms(b.phone, `Welcome to SkyScore by Ecobank, ${b.firstName}! Your agent ${user.name} registered you. We never ask for your PIN.`, "INFO");
  });
  const farmer = await getFarmer(fid);
  const bvnResult = bvn
    ? { verified: bvn.verified, nameMatch: bvn.nameMatch, provider: bvn.provider, message: bvn.message }
    : bvnNote
      ? { verified: false, nameMatch: false, provider: null, message: bvnNote }
      : null;
  return c.json({ farmer: farmerDto(farmer, collective), bvn: bvnResult }, 201);
});

farmerRoutes.get("/:id", async (c) => {
  const f = await getFarmer(c.req.param("id"));
  const [farms, apps, loans, sms] = await Promise.all([
    all<FarmRow>("SELECT * FROM farms WHERE farmer_id = ? ORDER BY created_at", f.id),
    all<ApplicationRow>("SELECT * FROM applications WHERE farmer_id = ? ORDER BY created_at DESC", f.id),
    all<LoanRow>("SELECT * FROM loans WHERE farmer_id = ? ORDER BY created_at DESC", f.id),
    smsFor(f.phone, 30),
  ]);
  const [farmer, farmList, appList, loanList] = await Promise.all([farmerOut(f), farmDtos(farms), applicationDtos(apps), loanDtos(loans)]);
  return c.json({ ...farmer, farms: farmList, applications: appList, loans: loanList, sms });
});

/** Put the farmer in a collective, change their role in it, or take them out (collectiveId null). */
farmerRoutes.post("/:id/collective", async (c) => {
  const b = await body(c, MembershipSchema);
  const f = await getFarmer(c.req.param("id"));
  await setMembership(f.id, b.collectiveId, b.role ?? "MEMBER", c.get("user").id);
  return c.json({ farmer: await farmerOut(await getFarmer(f.id)) });
});

farmerRoutes.post("/:id/verify-bvn", async (c) => {
  const f = await getFarmer(c.req.param("id"));
  const { bvn } = await body(c, BvnSchema);
  const r = await checkBvn(bvn, f.first_name, f.last_name, f.id);
  await run(
    "UPDATE farmers SET bvn_hash = ?, bvn_last4 = ?, bvn_verified = ?, bvn_checked_at = ?, bvn_provider = ? WHERE id = ?",
    r.verified ? r.hash : f.bvn_hash,
    r.verified ? r.last4 : f.bvn_last4,
    r.verified || f.bvn_verified,
    now(),
    r.provider,
    f.id,
  );
  await logEvent("farmer", f.id, r.verified ? "BVN_VERIFIED" : "BVN_FAILED", r.message, c.get("user").id);
  return c.json({ verified: r.verified, nameMatch: r.nameMatch, provider: r.provider, message: r.message, farmer: await farmerOut(await getFarmer(f.id)) });
});

farmerRoutes.post("/:id/ussd-pin", async (c) => {
  const f = await getFarmer(c.req.param("id"));
  const { pin } = await body(c, UssdPinSchema);
  await setUssdPin(f.id, pin);
  await logEvent("farmer", f.id, "USSD_PIN_SET", "USSD PIN set by the farmer at the agent's phone.", c.get("user").id);
  return c.json({ ok: true });
});

farmerRoutes.post("/:id/sms", async (c) => {
  const f = await getFarmer(c.req.param("id"));
  const { on } = await body(c, SmsSwitchSchema);
  await run("UPDATE farmers SET sms_ok = ? WHERE id = ?", on, f.id);
  await logEvent("farmer", f.id, on ? "SMS_ON" : "SMS_OFF", `SMS switched ${on ? "on" : "off"} at the farmer's request.`, c.get("user").id);
  return c.json({ farmer: await farmerOut(await getFarmer(f.id)) });
});

/* ── Fields ────────────────────────────────────────────────────────────── */

export const farmRoutes = new Hono<AppEnv>();
farmRoutes.use("*", requireAuth("agent", "officer"));

farmRoutes.get("/", async (c) => {
  const farmerId = c.req.query("farmerId");
  const rows = farmerId
    ? await all<FarmRow>("SELECT * FROM farms WHERE farmer_id = ? ORDER BY created_at DESC", farmerId)
    : await all<FarmRow>("SELECT * FROM farms ORDER BY created_at DESC LIMIT ?", intParam(c.req.query("limit"), 1, 500, 200));
  return c.json(await farmDtos(rows));
});

/**
 * Registered fields that share land with this boundary, largest share first. The share is measured against the
 * smaller of the two fields, so a small plot drawn inside a big one counts in full.
 */
async function overlaps(polygon: Polygon) {
  const [x0, y0, x1, y1] = bbox(polygon);
  // Fields are stored by their centre; a neighbour up to ~1 km past this field's edge could still reach into it.
  const near = await all<FarmRow>("SELECT * FROM farms WHERE lng BETWEEN ? AND ? AND lat BETWEEN ? AND ?", x0 - 0.01, x1 + 0.01, y0 - 0.01, y1 + 0.01);
  const area = areaHa(polygon);
  const key = polygonKey(polygon);
  return near
    .map((f) => {
      const shared = f.polygon_key === key ? Math.min(area, f.area_ha) : overlapHa(polygon, json<Polygon>(f.polygon)!);
      return { farm: f, sharedHa: shared, share: shared / Math.max(1e-9, Math.min(area, f.area_ha)) };
    })
    .filter((o) => o.sharedHa > 0)
    .sort((a, b) => b.share - a.share);
}

farmRoutes.post("/", async (c) => {
  const b = await body(c, FarmCreateSchema);
  const user = c.get("user");
  const farmer = await getFarmer(b.farmerId);
  const polygon = b.polygon as Polygon;
  // GPS walks drift by a few metres, so neighbours may touch; claiming a real share of someone's field may not.
  const clash = (await overlaps(polygon)).find((o) => o.share > getPolicy().lending.maxFieldOverlap);
  if (clash) {
    const pct = Math.round(clash.share * 100);
    if (clash.farm.farmer_id === farmer.id)
      throw conflict(`This boundary covers ${pct}% of "${clash.farm.name}", already registered for ${farmer.first_name}. Use that field instead of mapping it again.`);
    const owner = await one<FarmerRow>("SELECT * FROM farmers WHERE id = ?", clash.farm.farmer_id);
    const ownerName = owner ? `${owner.first_name} ${owner.last_name}` : "another farmer";
    // Someone else claiming the same land is worth an officer's attention, whoever turns out to be right.
    await tx(async () => {
      await logEvent(
        "farm",
        clash.farm.id,
        "OVERLAP_REFUSED",
        `A boundary for ${farmer.first_name} ${farmer.last_name} covering ${pct}% (${round(clash.sharedHa, 2)} ha) of this field was refused.`,
        user.id,
      );
      if (!(await one("SELECT 1 FROM alerts WHERE type = 'LAND_CLAIM' AND status = 'OPEN' AND farm_id = ?", clash.farm.id)))
        await run(
          "INSERT INTO alerts(id, loan_id, farm_id, type, severity, title, detail, status, created_at) VALUES(?,?,?,?,?,?,?,?,?)",
          id("alr"),
          null,
          clash.farm.id,
          "LAND_CLAIM",
          "WARN",
          "Another farmer claims this land",
          `${user.name} tried to map ${pct}% of ${clash.farm.name} (${ownerName}) as ${farmer.first_name} ${farmer.last_name}'s field. Check who farms it with the village head before either is financed again.`,
          "OPEN",
          now(),
        );
    });
    throw conflict(
      `This boundary covers ${pct}% (${round(clash.sharedHa, 2)} ha) of "${clash.farm.name}", registered to ${ownerName}. One piece of land backs one farmer's loan: walk the boundary again with both farmers and the village head.`,
    );
  }
  const crop = b.crop as CropKey;
  const [lng, lat] = centroid(polygon);
  const fid = id("farm");
  const name = b.name || `${farmer.first_name}'s ${getPolicy().crops[crop].label.toLowerCase()} field`;
  await run(
    `INSERT INTO farms(id, farmer_id, name, polygon, polygon_key, area_ha, lng, lat, crop, planting_month, tenure, place, state, map_method, mapped_by, created_at)
     VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    fid,
    farmer.id,
    name,
    JSON.stringify(polygon),
    polygonKey(polygon),
    round(areaHa(polygon), 3),
    round(lng, 6),
    round(lat, 6),
    crop,
    b.plantingMonth ?? null,
    b.tenure ?? null,
    b.place ?? null,
    b.state ?? null,
    b.mapMethod ?? null,
    user.id,
    now(),
  );
  // On a long-running server, start reading the history now so the score is ready when the farmer applies.
  // (Serverless instances can't work after responding: the application request does the reading instead.)
  const job = config.serverless ? null : await startAnalysis({ polygon, farmId: fid });
  if (job) await run("UPDATE farms SET analysis_id = ? WHERE id = ?", job.analysisId, fid);
  await logEvent("farm", fid, "MAPPED", `${name} mapped (${round(areaHa(polygon), 2)} ha, ${b.mapMethod ?? "map"}).`, user.id);
  return c.json({ farm: await farmDto(await getFarm(fid)), jobId: job?.id ?? null, analysisId: job?.analysisId ?? null }, 201);
});

farmRoutes.get("/:id", async (c) => c.json(await farmDto(await getFarm(c.req.param("id")))));

/** The field's satellite story, scored for its own farmer (as at the season's decision date by default). */
farmRoutes.get("/:id/analysis", async (c) => {
  const farm = await getFarm(c.req.param("id"));
  if (!farm.analysis_id) throw new ApiError(404, "This field hasn't been analysed yet.");
  const farmer = await one<FarmerRow>("SELECT * FROM farmers WHERE id = ?", farm.farmer_id);
  const collective = farmer?.collective_id ? await one<CollectiveRow>("SELECT * FROM collectives WHERE id = ?", farmer.collective_id) : null;
  const app = await one<ApplicationRow>("SELECT * FROM applications WHERE farm_id = ? ORDER BY created_at DESC LIMIT 1", farm.id);
  const asOfQ = c.req.query("asOf");
  const dto = await analysisDto(farm.analysis_id, {
    farmer: farmer ? farmerProfile(farmer, collective) : undefined,
    asOf: asOfQ && /^\d{4}-\d{2}-\d{2}$/.test(asOfQ) ? asOfQ : app ? decisionDate(app.season_year) : undefined,
    crop: farm.crop,
    plantingMonth: farm.planting_month ?? undefined,
    seasonYear: app?.season_year,
  });
  if (!dto) throw notFound("Analysis");
  return c.json(dto);
});

farmRoutes.post("/:id/analyse", async (c) => {
  const farm = await getFarm(c.req.param("id"));
  const fresh = c.req.query("fresh") === "1";
  const job = await startAnalysis({ polygon: json<Polygon>(farm.polygon)!, farmId: farm.id, fresh, paced: !config.serverless });
  await run("UPDATE farms SET analysis_id = ? WHERE id = ?", job.analysisId, farm.id);
  if (config.serverless) await job.finished;
  return c.json({ jobId: job.id, analysisId: job.analysisId, status: job.status }, config.serverless ? 200 : 202);
});

/* ── Land evidence ─────────────────────────────────────────────────────── */

farmRoutes.get("/:id/land", async (c) => {
  const farm = await getFarm(c.req.param("id"));
  return c.json(await landHistory(farm.id));
});

/** A field agent records the land document, the collective's attestation and the boundary witness. */
farmRoutes.post("/:id/land", async (c) => {
  const b = await body(c, LandCaptureSchema);
  const farm = await getFarm(c.req.param("id"));
  await captureLand(farm.id, b, c.get("user").id);
  return c.json({ farm: await farmDto(await getFarm(farm.id)), history: await landHistory(farm.id) }, 201);
});

/** A loan officer checks the evidence against the document. Whoever captured it can't check it. */
farmRoutes.post("/:id/land/check", requireRole("officer"), async (c) => {
  const b = await body(c, LandCheckSchema);
  const farm = await getFarm(c.req.param("id"));
  await checkLand(farm.id, b.outcome, b.note, c.get("user").id);
  return c.json({ farm: await farmDto(await getFarm(farm.id)), history: await landHistory(farm.id) });
});
