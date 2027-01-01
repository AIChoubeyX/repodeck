const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { HybridIndex, fuse, cosine } = require("../dist/hybrid");
const { RepositoryIndex } = require("../dist/retrieval");
const { MiniLM, unit } = require("../dist/embedding");
const { scan } = require("../dist/scan");
const a = Float32Array.of(1, 0),
	b = Float32Array.of(0, 1);
function setup(t) {
	const dir = path.resolve(__dirname, "../../.repodeck-local/v3/stage2");
	fs.mkdirSync(dir, { recursive: true });
	const root = fs.mkdtempSync(path.join(dir, "unit-"));
	t.after(() => fs.rmSync(root, { force: true, recursive: true }));
	const put = (name, text) => fs.writeFileSync(path.join(root, name), text);
	put("one.ts", "export function alpha(){return 1}");
	put("two.ts", "export function beta(){return 2}");
	const index = new RepositoryIndex(root);
	index.refresh();
	const inputs = [];
	const provider = {
		model: "mock",
		dimension: 2,
		async embed(text) {
			inputs.push(text);
			return [text.includes("beta") ? b : a];
		},
		async query() {
			return b;
		},
	};
	const engine = new HybridIndex(index, provider);
	const search = (q = {}) =>
		engine.search({ scope: index.scope, text: "alpha", mode: "dense", ...q });
	return { root, put, index, provider, engine, inputs, search };
}
test("normalized vectors and invalid values", () => {
	assert.equal(cosine(unit(Float32Array.of(3, 0), 2), a), 1);
	assert.equal(cosine(a, b), 0);
	assert.throws(() => unit(a, 3));
	for (const v of [0, Infinity, NaN])
		assert.throws(() => unit(Float32Array.of(v), 1));
});
test("aborted indexing survives reconstruction, guarded by model and preprocessing", async (t) => {
	const { root, index, provider, inputs } = setup(t);
	const q = { scope: index.scope, text: "alpha", mode: "hybrid" };
	const dir = path.join(root, "vectors");
	const engine = new HybridIndex(index, provider, dir);
	const stop = new AbortController();
	await assert.rejects(
		engine.search({
			...q,
			signal: stop.signal,
			progress: (n) => {
				if (n === 1) stop.abort();
			},
		}),
	);
	assert.equal(inputs.length, 1);
	const restored = new HybridIndex(index, provider, dir);
	const partial = await restored.search({ ...q, maxNew: 0 });
	assert.equal(partial.stats.covered, 1);
	assert.equal(partial.stats.hits, 1);
	const [a, b] = await Promise.all([restored.search(q), restored.search(q)]);
	assert.equal(a.stats.misses + b.stats.misses, 1);
	assert.equal(inputs.length, 2);
	assert.equal(
		(await restored.search({ ...q, representation: "source" })).stats.misses,
		2,
	);
	provider.model = "new-model";
	assert.equal(
		(await new HybridIndex(index, provider, dir).search(q)).stats.hits,
		0,
	);
});
test("RRF stable ties, no duplicate votes", () => {
	const x = { id: "x", rank: 1 },
		y = { id: "y", rank: 1 };
	const list = fuse([y, y], [x]);
	assert.deepEqual(
		list.map((c) => c.id),
		["x", "y"],
	);
	assert.equal(list[1].score, 1 / 61);
	assert.equal(fuse([x], [x])[0].score, 2 / 61);
});
test("scope, filters, evidence and final token budget", async (t) => {
	const { search, index } = setup(t);
	const r = await search();
	assert.equal(
		r.results[0].id,
		index.chunks().find((c) => c.symbol === "beta").id,
	);
	for (const q of [
		{ symbols: ["alpha"] },
		{ fileTypes: ["py"] },
		{ modules: ["absent"] },
		{ budget: 0, mode: "hybrid" },
	])
		assert.equal((await search(q)).results.length, 0);
	await assert.rejects(search({ scope: "foreign" }));
	await assert.rejects(search({ candidates: 101 }));
	await assert.rejects(search({ signal: AbortSignal.abort() }));
});
test("cache reuse, mutation, deletion, representation and revision", async (t) => {
	const { provider, root, search, index, put, engine } = setup(t);
	assert.equal((await search()).stats.misses, 2);
	assert.equal((await search()).stats.hits, 2);
	engine.cache.values().next().value.rows[0][0] = NaN;
	assert.equal((await search()).stats.misses, 1);
	put("one.ts", "export function alpha(){return 3}");
	index.refresh();
	assert.equal((await search()).stats.misses, 1);
	fs.unlinkSync(path.join(root, "two.ts"));
	index.refresh();
	assert.equal((await search()).results.length, 0);
	assert.equal(engine.cache.size, 1);
	provider.model = "revision2";
	assert.equal((await search()).stats.misses, 1);
	assert.equal((await search({ representation: "source" })).stats.misses, 1);
});
test("private reference trees and secrets excluded before inference and transfer", async (t) => {
	const { root, put, inputs, index, search } = setup(t);
	const dir = path.join(root, "references/presentations");
	fs.mkdirSync(dir, { recursive: true });
	put("references/presentations/private.ts", "export const marker=42");
	put("credentials.ts", `const apiKey='gsk_${"a".repeat(24)}'`);
	index.refresh();
	await search();
	assert.equal(inputs.length, 2);
	assert.ok(!inputs.join("").match(/marker|gsk_/));
	assert.throws(() => scan(dir));
	scan(root, {}, { inspect: (p) => assert.ok(!p.includes("private.ts")) });
});
test("failure and wrong dimension degrade explicitly", async (t) => {
	const { provider, search, index } = setup(t);
	provider.query = async () => Float32Array.of(1);
	const r = await search();
	assert.equal(r.mode, "sparse");
	assert.ok(r.fallback);
	assert.equal(r.results[0].symbol, "alpha");
	const engine = new HybridIndex(
		index,
		new MiniLM(path.join(index.root, "missing")),
	);
	assert.equal(
		(await engine.search({ scope: index.scope, text: "alpha", mode: "hybrid" }))
			.mode,
		"sparse",
	);
});
test("real local MiniLM windows and semantic search", {
	skip: process.env.REPODECK_MODEL_TEST !== "1",
}, async () => {
	const model = new MiniLM();
	const rows = await model.batch([
		"hello ".repeat(555),
		"remove incomplete records",
	]);
	assert.equal(rows[0].length, 3);
	assert.equal(rows[1][0].length, 384);
	const index = new RepositoryIndex(
		path.resolve(__dirname, "../../fixtures/quality/forecast"),
	);
	index.refresh();
	const r = await new HybridIndex(index, model).search({
		scope: index.scope,
		text: "Where are missing values discarded?",
		mode: "dense",
	});
	assert.equal(r.mode, "dense");
	assert.ok(r.results.some((c) => c.content.includes(".dropna()")));
});
test("timeouts and concurrent refresh cannot publish partial results", async (t) => {
	const { provider, index, search, engine } = setup(t);
	provider.embed = async () => {
		await new Promise((done) => setTimeout(done, 15));
		return [a];
	};
	assert.match((await search({ timeoutMs: 1 })).fallback, /timeout/);
	assert.equal(engine.cache.size, 0);
	provider.embed = async () => [a];
	provider.query = async () => {
		index.refresh();
		return a;
	};
	assert.equal((await search()).mode, "sparse");
	assert.equal(engine.cache.size, 0);
});
test("empty corpus and batch limits", async (t) => {
	const { index, search } = setup(t);
	index.clear();
	assert.equal((await search()).results.length, 0);
	await assert.rejects(new MiniLM().batch(Array(17).fill("hello")), /capacity/);
});
