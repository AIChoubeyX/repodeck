import { fixture } from "../tests/fixture.mjs";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
process.chdir(fileURLToPath(new URL("../../", import.meta.url)));
fs.mkdirSync(".repodeck-local", { recursive: true });
const base = fs.mkdtempSync(path.resolve(".repodeck-local", "db-")),
  dir = path.join(base, "cluster"),
  password = crypto.randomBytes(32).toString("hex"),
  pw = path.join(base, "pw"),
  port = String(51000 + crypto.randomInt(9000));
const env = {
  ...process.env,
  PGPASSWORD: password,
  PGUSER: "postgres",
  PGDATABASE: "postgres",
  PGHOST: "127.0.0.1",
  PGPORT: port,
};
const bin = (k) => "C:/Program Files/PostgreSQL/18/bin/" + k + ".exe";
const opts = { windowsHide: true, env, encoding: "utf8", timeout: 90000 };
function run(k, ...args) {
  const r = spawnSync(
    bin(k),
    args,
    k === "pg_ctl" ? { ...opts, stdio: "ignore" } : opts,
  );
  if (r.status !== 0) {
    console.log(
      k,
      r.status,
      r.error?.code,
      r.stderr?.replaceAll(password, "***").slice(-450),
    );
    throw Error("local PG failure");
  }
}
const sql = (...args) => run("psql", "-X", "-v", "ON_ERROR_STOP=1", ...args);
async function main() {
  fs.writeFileSync(pw, password);
  try {
    run(
      "initdb",
      "-D",
      dir,
      "-U",
      "postgres",
      "-A",
      "scram-sha-256",
      "--pwfile=" + pw,
      "--locale=C",
      "-E",
      "UTF8",
      "--no-sync",
    );
  } finally {
    fs.unlinkSync(pw);
  }
  run(
    "pg_ctl",
    "-D",
    dir,
    "-o",
    "-p " + port + " -h 127.0.0.1",
    "-l",
    path.join(base, "pg.log"),
    "-w",
    "start",
  );
  try {
    sql(
      "-c",
      "create role anon;create role authenticated;create role service_role bypassrls;",
    );
    sql("-f", "supabase/migrations/202612200001_profiles_and_credits.sql");
    await Promise.all(
      Array.from(
        { length: 12 },
        () =>
          new Promise((resolve, reject) => {
            const p = spawn(
              bin("psql"),
              [
                "-X",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                "set role service_role; select public.initialize_member('concurrency','a@example.test',null,null)",
              ],
              { ...opts, stdio: "ignore" },
            );
            p.on("exit", (c) =>
              c === 0 ? resolve() : reject(Error("concurrency")),
            );
          }),
      ),
    );
    sql("-f", "web/tests/credits.sql");
    sql("-f", "supabase/migrations/202612210001_workspace.sql");
    sql(
      "-c",
      "insert into public.cli_sessions(id,challenge) values('aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',repeat('a',64))",
    );
    const decisions = await Promise.all(
      Array.from(
        { length: 6 },
        () =>
          new Promise((resolve, reject) => {
            const p = spawn(
              bin("psql"),
              [
                "-X",
                "-At",
                "-q",
                "-v",
                "ON_ERROR_STOP=1",
                "-c",
                "set role service_role; select public.device_action('approve','aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',null,'concurrency',null) is not null",
              ],
              opts,
            );
            let out = "";
            p.stdout.on("data", (d) => (out += d));
            p.on("error", reject);
            p.on("close", (c) =>
              c === 0 ? resolve(out.trim()) : reject(Error("decision")),
            );
          }),
      ),
    );
    if (decisions.filter((x) => x === "t").length !== 1)
      throw Error("concurrent approvals");
    sql("-f", "web/tests/workspace.sql");
    sql("-f", "supabase/migrations/202612210002_generation.sql");
    await fixture(bin, opts, async () => {
      const results = await Promise.all(
        Array.from(
          { length: 6 },
          () =>
            new Promise((resolve, reject) => {
              const sub = spawn(
                bin("psql"),
                [
                  "-X",
                  "-qAt",
                  "-v",
                  "ON_ERROR_STOP=1",
                  "-c",
                  "select public.generation_action('reserve','concurrency',(select id from public.presentations),gen_random_uuid(),null)->>'state'",
                ],
                opts,
              );
              let result = "";
              sub.stdout.on("data", (chunk) => (result += chunk));
              sub.on("error", reject);
              sub.on("close", (code) =>
                code
                  ? reject(Error("reservation race"))
                  : resolve(result.trim()),
              );
            }),
        ),
      );
      if (
        results.filter((v) => v === "reserved").length !== 1 ||
        results.filter((v) => v === "busy").length !== 5
      )
        throw Error("reservation race");
      sql("-f", "web/tests/generation.sql");
    });
    sql("-f", "web/tests/draft.sql");
    console.log(
      "Draft reload, reservation race, rollback, ownership, debit and zero balance passed",
    );
    console.log(
      "Device race, replay, cancellation, expiry, ownership, reconnect and configuration passed",
    );
    console.log(
      "PostgreSQL 18 pass: 12 concurrent initializations, repeat, isolation, roles, RLS, negative check, rollback",
    );
  } finally {
    run("pg_ctl", "-D", dir, "-m", "fast", "-w", "stop");
  }
}
main().catch((e) => {
  console.error(e.message);
  process.exitCode = 1;
});
