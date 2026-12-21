import test from "node:test";
import assert from "node:assert/strict";
import {
  message,
  digest,
  decision,
} from "../src/modules/cli-sessions/protocol";
import { change } from "../src/modules/projects/schema";
import { readJson } from "../src/lib/security/request";
import { safeDestination } from "../src/lib/security/redirect";
const id = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
const secret = "b".repeat(64);
const finding = { title: "API routes", path: "src/index.ts", line: 1 };
const payload = {
  name: "task-manager",
  languages: ["TypeScript"],
  frameworks: [],
  coverage: { selected: 1, total: 2 },
  findings: [finding],
  fingerprint: "1".repeat(64),
};
const request = { action: "transfer", secret, id, payload };
test("public id preserves approved continuation, never accepts a credential", () => {
  for (const path of ["/connect/" + id, "/playground/" + id, "/new"]) {
    assert.equal(safeDestination(path), path);
    assert.equal(safeDestination(path + "?secret=x"), "/dashboard");
  }
  assert.ok(decision.safeParse({ id, approve: false }).success);
  assert.ok(!decision.safeParse({ id, approve: true, uid: "other" }).success);
  assert.notEqual(digest(secret), secret);
  assert.ok(!message.safeParse({ ...request, secret: "short" }).success);
});
test("strict structured transfer and bounded body", async () => {
  assert.ok(message.safeParse(request).success);
  for (const bad of [
    { source: "code" },
    { owner: "other" },
    { findings: [{ ...finding, quote: "raw" }] },
    ...[
      "../file",
      "/root/file",
      "C:/Users/x",
      ".env.local",
      "src/secrets.ts",
      "service-account.json",
    ].map((path) => ({ findings: [{ ...finding, path }] })),
  ]) {
    assert.ok(
      !message.safeParse({ ...request, payload: { ...payload, ...bad } })
        .success,
    );
  }
  assert.equal(
    await readJson(
      new Request("http://localhost", {
        method: "POST",
        body: JSON.stringify("x".repeat(49152)),
      }),
      49152,
    ),
    null,
  );
});
test("presentation writes cannot declare ownership, change status or select premium designs", () => {
  const config = {
    title: "Example",
    subtitle: "",
    count: 8,
    font: "Inter",
    purpose: "Product demonstration",
    aspect: "16:9",
    template: "Developer Minimal",
  };
  const body = { action: "save", id, config };
  assert.ok(change.safeParse(body).success);
  for (const invalid of [
    { owner: "uid" },
    { status: "completed" },
    { config: { ...config, template: "Blueprint" } },
  ])
    assert.ok(!change.safeParse({ ...body, ...invalid }).success);
});
