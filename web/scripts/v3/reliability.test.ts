import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { z } from "zod";
import { Investigation } from "./session";
import { Model, ledger } from "./model";
import { Journal, createProgress } from "./checkpoint";
import { coverage, dispatch, targeted } from "./planner";
import { canonical, synthesis, report } from "./knowledge";
import { facts, outline, render } from "./author";
const signal = new AbortController().signal;
const wait = async () => {};
function repo(t: TestContext, files: Record<string, string>) {
  const root = mkdtempSync(join(tmpdir(), "stage5b-"));
  t.after(() => rmSync(root, { force: true, recursive: true }));
  for (const [p, body] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  return root;
}
test("declared executable wins over scripts folder; eval and fixtures do not become production", async (t) => {
  const root = repo(t, {
    "package.json": JSON.stringify({
      name: "orders",
      scripts: {
        start: "node scripts/run.js",
        evaluate: "tsx web/scripts/v3/run.ts",
      },
    }),
    "scripts/run.js": "export function start(){return 42}",
    "web/scripts/v3/run.ts": "export function main(){return 12}",
    "fixtures/demo.ts": "export function demo(){return 5}",
  });
  const s = new Investigation(root, "a", signal);
  assert.equal(s.tree.status.get("scripts/run.js"), "entry");
  assert.equal(s.tree.status.get("web/scripts/v3/run.ts"), "experimental");
  assert.equal(s.tree.status.get("fixtures/demo.ts"), "fixture");
  const q = { tool: "inspect_module", module: ".\\web\\scripts\\v3\\run.ts" };
  assert.equal((await s.attempt(q))[0].path, "web/scripts/v3/run.ts");
  await s.attempt(q);
  assert.equal(s.issues.at(-1)?.code, "duplicate");
  for (const [module, code] of [
    ["../run.ts", "invalid_path"],
    [".env", "excluded"],
    ["missing", "unknown_module"],
  ]) {
    await s.attempt({ tool: "inspect_module", module });
    assert.equal(s.issues.at(-1)?.code, code);
  }
  await dispatch(s, "search_code", '{"text":"class"}', {});
  assert.equal(s.issues.at(-1)?.code, "unsupported");
  assert.equal((await s.attempt({ tool: "inspect_routes" })).length, 0);
  assert.equal(s.issues.at(-1)?.code, "empty");
});
test("stable range IDs survive replay, reject changed source and recover missing schema", async (t) => {
  const root = repo(t, {
    "store.ts": "export function save(){return database.save()}",
    "db.sql": "CREATE TABLE orders (id INT);",
    "api.ts": "export function call(){return fetch('/orders')}",
  });
  const s = new Investigation(root, "a", signal);
  await targeted(s, ["storage"], 2);
  assert.ok(coverage(s).find((c) => c.topic === "storage")!.evidence.length);
  const first = [...s.aliases.keys()][0];
  const other = new Investigation(root, "a", signal);
  other.replay = s.actions;
  await targeted(other, ["storage"], 2);
  assert.deepEqual(s.resolve(first), other.resolve(first));
  assert.throws(() => other.resolve("Efake"));
  writeFileSync(join(root, "store.ts"), "export function changed(){return 4}");
  const changed = new Investigation(root, "a", signal);
  await targeted(changed, ["storage"], 2);
  assert.throws(() => changed.resolve(first));
});
test("Python training fixture has different applicable objectives", (t) => {
  const s = new Investigation(
    repo(t, {
      "train.py":
        "def train(model, data):\n    model.fit(data)\n    return model.predict(data)\n",
    }),
    "a",
    signal,
  );
  assert.equal(s.overview.category, "machine learning");
  assert.ok(s.tree.available.includes("inference"));
  assert.ok(!s.tree.available.includes("routes"));
});
test("signed checkpoints preserve consumed requests and prevent changed-input replays", async (t) => {
  const root = repo(t, {});
  const j = new Journal(root),
    path = join(root, "checkpoint");
  const binding = createProgress(
    {
      owner: "alice",
      scope: "scope",
      key: "version",
      fingerprint: "hash",
      settings: "settings",
    },
    Date.now() + 30000,
  );
  const schema = z.strictObject({ ok: z.boolean() });
  let count = 0;
  const send = async () => {
    count++;
    return { text: '{"ok":true}' };
  };
  const m = new Model(send, signal, wait, binding.ledger, () =>
    j.checkpoint(path, binding),
  );
  await m.ask("plan", schema, "plan", {});
  const p = j.resume(path, binding);
  assert.equal(p.ledger.usage.length, 1);
  await new Model(send, signal, wait, p.ledger).ask("plan", schema, "plan", {});
  assert.equal(count, 1);
  await assert.rejects(
    new Model(send, signal, wait, p.ledger).ask("plan", schema, "plan", {
      different: true,
    }),
  );
  assert.throws(() => j.resume(path, { ...binding, owner: "bob" }));
  delete p.ledger.replies.plan;
  await assert.rejects(
    new Model(send, signal, wait, p.ledger).ask("plan", schema, "plan", {}),
    /Unresolved/,
  );
  assert.equal(count, 1);
  writeFileSync(path, '{"body":"{}","tag":"invalid"}');
  assert.throws(() => j.resume(path, binding));
});
test("malformed JSON retries once with schema guidance, truncation fails closed", async () => {
  const schema = z.strictObject({ ok: z.boolean() });
  const state = ledger();
  const m = new Model(
    async (b) =>
      b.response_format.type === "json_object"
        ? { text: '{"ok":true}' }
        : { text: "{" },
    signal,
    wait,
    state,
  );
  assert.ok((await m.ask("verify", schema, "", {})).ok);
  assert.equal(state.usage.length, 2);
  const partial = new Model(
    async () => ({ text: '{"ok":true}', finishReason: "length" }),
    signal,
    wait,
  );
  await assert.rejects(partial.ask("verify", schema, "", {}), /Completion/);
  assert.equal(partial.usage.length, 1);
});
test("supported static call produces an editable connector; lost capability fails", async (t) => {
  const root = repo(t, {
    "flow.ts":
      "export function trimLabel(value:string){return value.trim()}\nexport function routeParcel(value:string){return trimLabel(value)}",
  });
  const s = new Investigation(root, "a", signal);
  await s.call({ tool: "inspect_module", module: "flow.ts" });
  const keys = [...s.aliases.keys()];
  const data = synthesis.parse({
    category: "backend",
    questions: [],
    findings: ["purpose", "capabilities", "components", "workflows"].map(
      (topic, i) => ({
        topic,
        status: "implemented",
        text: [
          "Route parcels",
          "Trim parcel labels",
          "Route calls trimLabel",
          "Trim before returning",
        ][i],
        support: keys.map((id) => ({
          id,
          quote: s.resolve(id).content.trim().slice(0, 38),
        })),
      }),
    ),
  });
  const k = canonical(s, data);
  const f = facts(s, k);
  assert.ok(report(s, k, data).questions.length);
  assert.ok(f.context.links.includes("routeParcel -> trimLabel"));
  const result = outline.parse({
    slides: ["title", "overview", "architecture", "workflow", "comparison"].map(
      (type, i) => ({
        type,
        title: [
          "Parcel",
          "Clean labels",
          "Label routing",
          "Order of operations",
          "Scope",
        ][i],
        items: [
          ["Route parcels by label"],
          ["Accept the label", "Trim parcel labels", "Return the result"],
          ["Route dispatch", "routeParcel -> trimLabel", "Trim strips spaces"],
          ["Receive input", "Remove outer spaces", "Send normalized label"],
          ["Consistent whitespace", "Storage is unknown"],
        ][i],
        citations: ["F0", "F1", "F2", "F3"],
        notes: "",
      }),
    ),
  });
  const config = {
    title: "Parcel",
    subtitle: "",
    purpose: "Technical project overview",
    count: 5,
    aspect: "16:9",
    template: "Developer Minimal",
    font: "Inter",
  } as const;
  const deck = render(result, config, k, f);
  assert.ok(deck.slides[2].elements.some((e) => e.type === "connector"));
  for (const slide of result.slides) slide.citations = ["F0", "F2", "F3"];
  assert.throws(() => render(result, config, k, f), /capability/);
});
