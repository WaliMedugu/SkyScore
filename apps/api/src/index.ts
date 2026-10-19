// Start the SkyScore server: API and website on one port, connected to Supabase Postgres.
import { networkInterfaces } from "node:os";
import { serve } from "@hono/node-server";
import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { closeDb, one } from "./db.ts";
import { refreshPolicy } from "./policy.ts";

try {
  await one("SELECT 1");
  await refreshPolicy(true);
} catch (e) {
  console.error(`\n  Can't reach the database: ${e instanceof Error ? e.message : e}`);
  console.error("  Set DATABASE_URL in .env to the Supabase transaction pooler connection string (port 6543).\n");
  process.exit(1);
}

const app = createApp();
const server = serve({ fetch: app.fetch, port: config.port, hostname: config.host }, (info) => {
  const lan = Object.values(networkInterfaces())
    .flat()
    .filter((i) => i && i.family === "IPv4" && !i.internal)
    .map((i) => `http://${i!.address}:${info.port}`);
  console.log("\n  SkyScore is up");
  console.log(`  Local:    http://localhost:${info.port}`);
  for (const u of lan) console.log(`  Network:  ${u}`);
  console.log(`  API docs: http://localhost:${info.port}/docs\n`);
});

const stop = async () => {
  server.close();
  await closeDb();
  process.exit(0);
};
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
