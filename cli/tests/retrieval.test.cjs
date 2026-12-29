const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { RepositoryIndex, terms } = require("../dist/retrieval");
const { partition } = require("../dist/chunks");
const { intelligence } = require("../dist/semantic");
const { preview } = require("../dist/init");
function fixture(t) {
	const base = path.resolve(__dirname, "../../.repodeck-local/v3");
	fs.mkdirSync(base, { recursive: true });
	const root = fs.mkdtempSync(path.join(base, "test-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	return {
		root,
		index: new RepositoryIndex(root),
		add: (file, data) => fs.writeFileSync(path.join(root, file), data),
	};
}
test("AST chunks preserve functions, parent methods and line references", () => {
	const fn = "export function checkStock(){\n return 42;\n}";
	const js =
		"import './db';\n" +
		fn +
		"\nclass Ledger {\n post() {return checkStock()}\n}";
	const f = partition("src/store.ts", js);
	const c = f.chunks.find((x) => x.symbol === "checkStock");
	assert.equal(c.content, fn);
	assert.deepEqual([c.start, c.end], [2, 4]);
	assert.ok(f.chunks.some((x) => x.parent === "Ledger" && x.symbol === "post"));
	assert.deepEqual(f.exports, ["checkStock"]);
	const huge = partition(
		"a.js",
		"function run(){\n" + " work();\n".repeat(400) + "}",
	).chunks;
	assert.ok(huge.length >= 2 && huge.every((x) => x.content.length <= 2400));
	assert.ok(huge.some((x) => x.parent === "run"));
	const fallback = partition("task.py", "import csv\ndef handle():\n return 1");
	assert.equal(fallback.chunks[1].symbol, "handle");
});
test("BM25 identifier terms, scoped filters, budget, dependencies and deterministic rank", (t) => {
	const { index, add, root } = fixture(t);
	fs.mkdirSync(path.join(root, "orders"));
	add("orders/service.ts", "export function placeOrder(){return 1}");
	add(
		"orders/routes.ts",
		"import {placeOrder} from './service'\nrouter.post('/orders',placeOrder)",
	);
	add("README.md", "# Orders\nOrder inventory");
	const report = index.refresh();
	assert.equal(
		report.files.find((x) => x.path.endsWith("routes.ts")).links[0].target,
		"orders/service.ts",
	);
	for (const word of [
		"placeOrder",
		"PlaceOrder",
		"place_order",
		"src/place-order.ts",
	])
		assert.ok(terms(word).includes("order"));
	assert.ok(terms("placeOrder").includes("placeorder"));
	const q = {
		scope: index.scope,
		text: "placeOrder",
		fileTypes: ["ts"],
		modules: ["orders"],
	};
	assert.equal(
		report.files.find((f) => f.path.endsWith("routes.ts")).links[0].bindings[0]
			.verifiedExport,
		true,
	);
	const hits = index.search(q).results;
	assert.equal(hits[0].symbol, "placeOrder");
	assert.deepEqual(index.search(q).results, hits);
	for (const options of [
		{ budget: 1 },
		{ fileTypes: ["py"] },
		{ modules: ["other"] },
		{ symbols: ["other"] },
	])
		assert.equal(index.search({ ...q, ...options }).results.length, 0);
	assert.throws(() => index.search({ ...q, scope: "other" }));
});
test("scanner policies and cache invalidation prevent excluded content returning", (t) => {
	const { index, add, root } = fixture(t);
	const marker = "sensitiveCanary";
	add("ok.ts", "export const safeValue=42");
	add(".gitignore", "private.ts\n");
	add("private.ts", marker);
	add(".env", marker);
	add("X".repeat(40) + ".ts", marker);
	add("worker.ts", "function task(){}\nconst password = '" + marker + "'");
	add("db.ts", "const client = 'gsk_" + marker + "'");
	fs.symlinkSync(path.dirname(root), path.join(root, "escape"), "junction");
	const report = index.refresh();
	assert.equal(report.skippedLinks, 1);
	assert.ok(!JSON.stringify(report).includes("X".repeat(40)));
	assert.equal(report.files.length, 1);
	assert.ok(!JSON.stringify([report, index.chunks()]).includes(marker));
	assert.equal(
		index.search({ scope: index.scope, text: marker }).results.length,
		0,
	);
	const original = index.chunks()[0].id;
	assert.equal(index.refresh().reused, 1);
	assert.equal(index.chunks()[0].id, original);
	add("ok.ts", "export const safeValue=43");
	assert.equal(index.refresh().reused, 0);
	assert.notEqual(index.chunks()[0].id, original);
	add("ok.ts", "const token='" + marker + "'");
	index.refresh();
	assert.equal(index.chunks().length, 0);
	add("ok.ts", "export function run(){}");
	index.refresh();
	fs.unlinkSync(path.join(root, "ok.ts"));
	index.refresh();
	assert.equal(index.chunks().length, 0);
});
test("independent index reaches beyond V2 selection and signals truncation", (t) => {
	const { index, add } = fixture(t);
	for (let i = 0; i < 105; i++) add(i + ".py", "def evaluate(): return 1");
	assert.equal(index.refresh().files.length, 105);
	for (const key of ["files", "bytes", "entries", "chunks", "memory"])
		assert.ok(index.refresh({ [key]: 1 }).partial.includes(key));
});
test("inspection cannot grant eligibility to independent exercises", () => {
	const root = path.resolve(__dirname, "../../fixtures/quality/exercises");
	const index = new RepositoryIndex(root);
	assert.equal(index.refresh().files.length, 2);
	assert.equal(intelligence(preview(root)).eligibility.status, "ineligible");
});
