// Build SkyScore for Vercel with the Build Output API (https://vercel.com/docs/build-output-api/v3):
//   .vercel/output/static/              the website (and the Flutter field app at /field/) on Vercel's CDN
//   .vercel/output/functions/api.func/  the whole API as one Node.js function (data lives in Supabase)
// Vercel runs this as the project's build command (see vercel.json). Locally: node scripts/build-vercel.mjs
import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, ".vercel", "output");
const STATIC = join(OUT, "static");
const FUNC = join(OUT, "functions", "api.func");
const step = (msg) => console.log(`\n▸ ${msg}`);
const sh = (cmd, env = {}) => execSync(cmd, { cwd: ROOT, stdio: "inherit", env: { ...process.env, ...env } });

function sizeOf(dir) {
  let total = 0;
  for (const e of readdirSync(dir, { withFileTypes: true })) total += e.isDirectory() ? sizeOf(join(dir, e.name)) : statSync(join(dir, e.name)).size;
  return total;
}
const mb = (b) => `${(b / 1048576).toFixed(1)} MB`;

rmSync(OUT, { recursive: true, force: true });
mkdirSync(STATIC, { recursive: true });
mkdirSync(FUNC, { recursive: true });

step("Website (Vite)");
sh("npm run build -w @skyscore/web");
cpSync(join(ROOT, "apps", "web", "dist"), STATIC, {
  recursive: true,
  // Flutter's debug symbol files aren't needed to run the field app.
  filter: (src) => !src.endsWith(".symbols"),
});
if (!existsSync(join(STATIC, "field", "index.html"))) console.warn("  (no Flutter field app in apps/web/public/field — run `npm run build:field` to include it)");

step("API function (esbuild → one ES module)");
await build({
  entryPoints: [join(ROOT, "apps", "api", "src", "vercel.ts")],
  outfile: join(FUNC, "index.mjs"),
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node24",
  sourcemap: false,
  legalComments: "none",
  logLevel: "warning",
  // Marks the bundle as serverless; bundled CommonJS dependencies get a working `require`.
  define: { "process.env.SKYSCORE_SERVERLESS": '"1"' },
  banner: { js: "import { createRequire as __skyCreateRequire } from 'node:module'; const require = __skyCreateRequire(import.meta.url);" },
});

writeFileSync(
  join(FUNC, ".vc-config.json"),
  JSON.stringify(
    {
      runtime: "nodejs24.x",
      handler: "index.mjs",
      launcherType: "Nodejs",
      shouldAddHelpers: false,
      supportsResponseStreaming: true,
      // Reading a never-seen field can take a minute; the daily monitoring run gets the full budget.
      maxDuration: 300,
      // Closest Vercel region to both Nigeria and the satellite archive (Microsoft Planetary Computer, West Europe).
      regions: [process.env.SKYSCORE_REGION ?? "lhr1"],
    },
    null,
    2,
  ),
);

step("Routing");
writeFileSync(
  join(OUT, "config.json"),
  JSON.stringify(
    {
      version: 3,
      // Daily monitoring from space, 06:00 West Africa Time. Vercel sends CRON_SECRET as a bearer token.
      crons: [{ path: "/api/v1/cron/daily", schedule: "0 5 * * *" }],
      routes: [
        { src: "^/assets/(.*)$", headers: { "cache-control": "public, max-age=31536000, immutable" }, continue: true },
        // Every API path goes to the one function (it restores the original path from __p if needed).
        { src: "^/(api/.*|docs|openapi\\.json)$", dest: "/api?__p=$1" },
        { handle: "filesystem" },
        // The Flutter field app and the React single-page app each handle their own client-side routes.
        { src: "^/field(/.*)?$", dest: "/field/index.html" },
        { src: "^/(.*)$", dest: "/index.html" },
      ],
    },
    null,
    2,
  ),
);

console.log(`\n✓ Build output ready in ${relative(ROOT, OUT)}`);
console.log(`  static   ${mb(sizeOf(STATIC))}`);
console.log(`  function ${mb(sizeOf(FUNC))} (limit 250 MB)`);
