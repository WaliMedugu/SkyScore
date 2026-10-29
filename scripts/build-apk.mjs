// Build the field app's release APK for one SkyScore server.
//
//   npm run build:apk -- https://skyscore.example
//
// The server address is compiled into the app, which has no server setting. The APK stays with the app
// (apps/field/build/app/outputs/flutter-apk/app-release.apk); it is installed on phones directly.
import { spawnSync } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const apiUrl = (process.argv[2] ?? "").replace(/\/+$/, "");
if (!/^https?:\/\/[A-Za-z0-9.:\-/_]+$/.test(apiUrl)) {
  console.error("Give the server the app should use, for example: npm run build:apk -- https://skyscore.example");
  process.exit(1);
}

const field = join(ROOT, "apps", "field");
const args = ["build", "apk", "--release", "--target-platform", "android-arm,android-arm64", `--dart-define=API_URL=${apiUrl}`];
// apps/field/quickstart.json (not in Git) compiles staff accounts in, so the app opens on a role picker.
if (existsSync(join(field, "quickstart.json"))) args.push("--dart-define-from-file=quickstart.json");
// flutter is a .bat file on Windows, which only a shell can start; the URL was checked above, so the line is safe.
const r =
  process.platform === "win32"
    ? spawnSync(`flutter ${args.join(" ")}`, { cwd: field, stdio: "inherit", shell: true })
    : spawnSync("flutter", args, { cwd: field, stdio: "inherit" });
if (r.status !== 0) process.exit(r.status ?? 1);

const apk = join(field, "build", "app", "outputs", "flutter-apk", "app-release.apk");
console.log(`APK for ${apiUrl}: ${apk} (${(statSync(apk).size / 1e6).toFixed(1)} MB). Install it with \`adb install -r\` or share the file.`);
