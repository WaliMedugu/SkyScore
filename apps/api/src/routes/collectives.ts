// Collectives: the cooperatives, farmers' associations and aggregator companies that borrow for their members.
import { Hono } from "hono";
import { requireAuth, requireRole, type AppEnv } from "../auth.ts";
import { collectiveDetail, collectiveDto, createCollective, listCollectives, setCollectiveStatus, updateCollective } from "../collectives.ts";
import { CollectiveCreateSchema, CollectivePatchSchema, CollectiveStatusSchema } from "../schemas.ts";
import { body } from "../util.ts";

export const collectiveRoutes = new Hono<AppEnv>();
collectiveRoutes.use("*", requireAuth("agent", "officer"));

collectiveRoutes.get("/", async (c) => c.json(await listCollectives()));

collectiveRoutes.post("/", async (c) => {
  const b = await body(c, CollectiveCreateSchema);
  return c.json(collectiveDto(await createCollective(b, c.get("user").id)), 201);
});

collectiveRoutes.get("/:id", async (c) => c.json(await collectiveDetail(c.req.param("id"))));

collectiveRoutes.patch("/:id", async (c) => {
  const b = await body(c, CollectivePatchSchema);
  await updateCollective(c.req.param("id"), b, c.get("user").id);
  return c.json(await collectiveDetail(c.req.param("id")));
});

/** An officer checks the registration certificate and verifies the collective (or reinstates a suspended one). */
collectiveRoutes.post("/:id/verify", requireRole("officer"), async (c) => {
  const { note } = await body(c, CollectiveStatusSchema);
  await setCollectiveStatus(c.req.param("id"), "VERIFIED", note, c.get("user").id);
  return c.json(await collectiveDetail(c.req.param("id")));
});

/** Suspended collectives' members can't apply until an officer reinstates it. */
collectiveRoutes.post("/:id/suspend", requireRole("officer"), async (c) => {
  const { note } = await body(c, CollectiveStatusSchema);
  await setCollectiveStatus(c.req.param("id"), "SUSPENDED", note, c.get("user").id);
  return c.json(await collectiveDetail(c.req.param("id")));
});
