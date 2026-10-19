// Vercel Function entry: the whole Hono app behind Vercel's Node launcher. Bundled by scripts/build-vercel.mjs.
import type { IncomingMessage, ServerResponse } from "node:http";
import { getRequestListener } from "@hono/node-server";
import { createApp } from "./app.ts";

const listener = getRequestListener(createApp().fetch);
const API_PATH = /^\/(api\/|docs$|openapi\.json$)/;

export default async function handler(req: IncomingMessage, res: ServerResponse) {
  // Routing sends /api/*, /docs and /openapi.json here as /api?__p=<path>. Vercel normally keeps the original
  // path; if it ever arrives as /api, rebuild it from __p. Either way, drop the helper parameter.
  const url = new URL(req.url ?? "/", "http://localhost");
  const original = url.searchParams.get("__p");
  if (original !== null) {
    url.searchParams.delete("__p");
    if (!API_PATH.test(url.pathname)) url.pathname = `/${original}`;
    req.url = `${url.pathname}${url.search}`;
  }
  return listener(req, res);
}
