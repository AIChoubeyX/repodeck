import { rmSync } from "node:fs";
import { buildSync } from "esbuild";
// Invoked only with the disposable PostgreSQL runner. No hosted SDK or sign-in.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
const require = createRequire(import.meta.url);
export async function fixture(bin, opts, race) {
  const { connect } = require("../../cli/dist/init.js");
  const call = (query, values) => {
    const args = Object.entries(values).flatMap(([k, v]) => [
      "-v",
      k + "=" + v,
    ]);
    const r = spawnSync(
      bin("psql"),
      ["-X", "-qAt", "-v", "ON_ERROR_STOP=1", ...args],
      { ...opts, input: "set role service_role; select " + query + ";" },
    );
    if (r.status !== 0) throw Error("Synthetic RPC adapter failed");
    return JSON.parse(r.stdout.trim() || "null");
  };
  let pid;
  const identity = "concurrency";
  await connect("http://localhost:3000", resolve("fixtures/quality/harvest"), {
    async post(body) {
      const digest = createHash("sha256").update(body.secret).digest("hex");
      return call(
        "public.device_action(:'op',nullif(:'id','')::uuid,:'hash',null,:'payload'::jsonb)",
        {
          op: body.action,
          id: body.id ?? "",
          hash: digest,
          payload: JSON.stringify(body.payload ?? null),
        },
      );
    },
    open(url) {
      const id = new URL(url).pathname.split("/").pop();
      if (url.includes("/connect/"))
        assert.ok(
          call("public.device_action('approve',:'id',null,:'uid',null)", {
            id,
            uid: identity,
          }).ok,
        );
      else pid = id;
    },
    wait: async () => {},
    confirm: async (account, payload) =>
      account === "updated@example.test" &&
      payload.name === "harvest" &&
      payload.findings.length > 0,
  });
  assert.ok(pid);
  const [row] = call("public.workspace_action('get',:'uid',:'id',null)", {
    uid: identity,
    id: pid,
  });
  assert.equal(row.project.name, "harvest");
  assert.equal(row.presentation.status, "configuration");
  assert.ok(row.project.findings.length > 0);
  assert.ok(!("fingerprint" in row.project));
  assert.ok(!("selectedFiles" in row.project));
  await race();
  function loadService() {
    const output = resolve(
      ".repodeck-local",
      "generated-service-" + crypto.randomUUID() + ".cjs",
    );
    try {
      buildSync({
        absWorkingDir: process.cwd(),
        entryPoints: ["web/src/modules/generation/service.ts"],
        tsconfig: "web/tsconfig.json",
        bundle: true,
        platform: "node",
        outfile: output,
      });
      return require(output);
    } finally {
      rmSync(output, { force: true });
    }
  }
  const { generate, input } = loadService();
  const a = input.parse({
    id: row.presentation.id,
    requestId: crypto.randomUUID(),
    mode: "deterministic",
    reviewed: true,
    consent: true,
    config: {
      title: "Harvest tour",
      subtitle: "Interface and stack",
      purpose: "Technical project overview",
      template: "Developer Minimal",
      count: 5,
      font: "Inter",
      aspect: "16:9",
    },
  });
  const op = async (action, payload = null) => {
    const encoded = Buffer.from(JSON.stringify(payload)).toString("base64");
    return call(
      "public.generation_action(:'action',:'uid',:'pid',:'rid',convert_from(decode('" +
        encoded +
        "','base64'),'UTF8')::jsonb)",
      { uid: identity, pid: a.id, rid: a.requestId, action },
    );
  };
  await generate(a, op, () => {
    throw Error("unexpected AI request");
  });
  const saved = await op("read");
  assert.equal(saved.slides.length, 5);
  assert.deepEqual(saved, await op("read"));
  await generate(a, op, () => {
    throw Error("duplicate generation");
  });
  assert.deepEqual(saved, await op("read"));
  console.log(
    "Compiled CLI through synthetic browser and local SQL adapter passed",
  );
}
