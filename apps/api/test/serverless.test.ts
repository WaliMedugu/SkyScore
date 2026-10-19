// The API as it runs on Vercel: no background work between requests, so each request finishes its own job.
import { beforeAll, describe, expect, it } from "vitest";
import { fields, setToday, staff } from "./harness.ts";

type App = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };
let app: App;
let token = "";

async function req(method: string, path: string, body?: unknown) {
  const res = await app.request(path, {
    method,
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return { status: res.status, data: (await res.json()) as any };
}

beforeAll(async () => {
  const { config } = await import("../src/config.ts");
  config.serverless = true;
  const { createApp } = await import("../src/app.ts");
  app = createApp();
  token = (await staff("agent")).token;
  setToday("2026-05-20");
});

describe("serverless mode", () => {
  it("scores an application within the request that creates it", async () => {
    const coop = await req("POST", "/api/v1/collectives", { name: "Bida Rice Farmers Cooperative", kind: "COOPERATIVE", state: "Niger" });
    expect(coop.status).toBe(201);
    const f = await req("POST", "/api/v1/farmers", { firstName: "Ada", lastName: "Musa", phone: "08033445566", consent: true, collectiveId: coop.data.id });
    expect(f.status).toBe(201);
    const farm = await req("POST", "/api/v1/farms", { farmerId: f.data.farmer.id, polygon: fields["showcase-bida"].polygon, crop: "rice" });
    expect(farm.status).toBe(201);
    expect(farm.data.jobId).toBeNull();
    const t0 = Date.now();
    const a = await req("POST", "/api/v1/applications", { farmId: farm.data.farm.id, seasonYear: 2026 });
    expect(a.status).toBe(201);
    expect(a.data.application.status).not.toBe("ANALYZING");
    expect(a.data.application.score).toBeGreaterThan(0);
    expect(Date.now() - t0).toBeLessThan(10_000);
  });
});
