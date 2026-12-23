const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { select } = require("../dist/selection");
const { preview } = require("../dist/init");
const out = path.resolve(__dirname, "../../.repodeck-local/phase5");
test("nested ignore, secrets and module diversity survive constrained selection", (t) => {
	fs.mkdirSync(out, { recursive: true });
	const dir = fs.mkdtempSync(path.join(out, "test-"));
	t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
	function put(file, text) {
		const p = path.join(dir, file);
		fs.mkdirSync(path.dirname(p), { recursive: true });
		fs.writeFileSync(p, text);
	}
	for (let i = 0; i < 120; i++)
		put(`ui/styles/${i}.css`, `h1 { margin: ${i}px }`);
	put(
		"domain/modules/orders/worker.ts",
		"export function dispatch(){return 1}",
	);
	put("domain/modules/orders/.gitignore", "hidden.ts");
	put("domain/modules/orders/hidden.ts", "throw Error()");
	put("web/pages/CartPage.tsx", "export function Cart(){return <p>Cart</p>}");
	put("api/controllers/items.ts", "export function find(){return []}");
	put("research/run.py", "model.fit(x,y)");
	put("api/.env", "PRIVATE=none");
	const selection = select(dir, { maxFiles: 4 });
	assert.deepEqual(
		selection.report.selectedFiles.map((f) => f.path.split("/")[0]).sort(),
		["api", "domain", "research", "web"],
	);
	const output = path.join(out, `${path.basename(dir)}.json`);
	t.after(() => fs.rmSync(output, { force: true }));
	const result = preview(dir, output);
	const audit = JSON.parse(fs.readFileSync(output, "utf8"));
	assert.ok(audit.files.some((f) => f.reason === "ignored"));
	assert.ok(audit.files.some((f) => f.reason === "sensitive"));
	assert.ok(!JSON.stringify(audit).includes("return 1"));
	assert.equal(result.metrics.selected, 100);
	assert.equal(result.metrics.analyzed, 100);
});
test("held-out library, backend, frontend and ML evidence survives local analysis", () => {
	for (const [name, pattern] of [
		["heldout/library", /loans/],
		["next", /JSX/],
		["backend", /Express/],
		["benchmark/ml", /fit|prediction|training/i],
	]) {
		const p = preview(path.resolve(__dirname, "../../fixtures", name));
		assert.ok(
			p.findings.some((f) => pattern.test(f.title)),
			name,
		);
		assert.equal(p.metrics.groups.length, p.findings.length);
		assert.equal(
			new Set(p.findings.map((f) => f.title)).size,
			p.findings.length,
		);
		assert.ok(JSON.stringify(p).length < 48000);
	}
});
