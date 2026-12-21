import { parseEnv } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../", import.meta.url)));
try {
  const source = parseEnv(readFileSync("../.env", "utf8"));
  const defaults = parseEnv(readFileSync(".env.example", "utf8"));
  const keys = [
    "NEXT_PUBLIC_APP_NAME",
    "NEXT_PUBLIC_APP_URL",
    "NEXT_PUBLIC_FIREBASE_API_KEY",
    "NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN",
    "NEXT_PUBLIC_FIREBASE_PROJECT_ID",
    "NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET",
    "NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID",
    "NEXT_PUBLIC_FIREBASE_APP_ID",
    "FIREBASE_PROJECT_ID",
    "GOOGLE_APPLICATION_CREDENTIALS",
    "SUPABASE_URL",
    "SUPABASE_SECRET_KEY",
  ];
  const env = Object.fromEntries(
    keys.map((k) => [k, source[k] || defaults[k]]),
  );
  for (const k of keys)
    if (!env[k] || /[\r\n"$]/.test(env[k])) throw Error("format");
  env.GOOGLE_APPLICATION_CREDENTIALS = resolve(
    "..",
    env.GOOGLE_APPLICATION_CREDENTIALS,
  ).replaceAll("\\", "/");
  const json = JSON.parse(
    readFileSync(env.GOOGLE_APPLICATION_CREDENTIALS, "utf8"),
  );
  if (
    json.type !== "service_account" ||
    !json.client_email ||
    !json.private_key ||
    json.project_id !== env.NEXT_PUBLIC_FIREBASE_PROJECT_ID
  )
    throw Error("admin");
  if (process.argv.includes("--use-admin-project-id"))
    env.FIREBASE_PROJECT_ID = json.project_id;
  if (env.FIREBASE_PROJECT_ID !== json.project_id) throw Error("mismatch");
  writeFileSync(
    ".env.local",
    keys.map((k) => k + '="' + env[k] + '"').join("\n") + "\n",
    { flag: "wx", mode: 0o600 },
  );
  console.log("Created web/.env.local. Restart Next.js.");
} catch (e) {
  console.error(
    e.code === "EEXIST"
      ? "Existing .env.local preserved."
      : e.message === "mismatch"
        ? "Firebase project IDs differ. Check configuration."
        : "Check required website variables and Admin credential file.",
  );
  process.exitCode = 1;
}
