const { resolve } = require("node:path");
const fs = require("node:fs");
const { RepositoryIndex } = require("../dist/retrieval");
const { HybridIndex } = require("../dist/hybrid");
const { localModel } = require("../dist/embedding");
const { EvidenceGraph } = require("../dist/graph");
const { Registry, assess } = require("../dist/tools");
const { investigateOffline } = require("../dist/offline");
const original = require("./cases.cjs");
const { extra } = require("./hybrid.cjs");
const cases = {
	...extra,
	transit: [
		[
			"How does issuing a pass affect the balance?",
			"routes.ts:3",
			"passes.ts:2",
			"ledger.ts:4",
		],
		[
			"Where is a fare rejected during pass creation?",
			"routes.ts:3",
			"passes.ts:2",
			"ledger.ts:3",
		],
		["Where is a passport renewed?"],
	],
	exercises: [["Where is the account database connected?"]],
};
const dir = resolve(__dirname, "../../.repodeck-local/v3/stage3");
const out = { projects: {}, queries: [] };
async function main() {
	fs.mkdirSync(dir, { recursive: true });
	for (const key of new Set([
		"cli",
		...Object.keys(original),
		...Object.keys(cases),
	])) {
		const root = resolve(
			__dirname,
			{ auth: "../../web/src/modules/auth", cli: "../src" }[key] ??
				"../../fixtures/quality/" + key,
		);
		const t = performance.now(),
			i = new RepositoryIndex(root),
			r = i.refresh(),
			g = new EvidenceGraph(i),
			engine = new HybridIndex(i),
			registry = new Registry(g, engine);
		const rows = [...(original[key] ?? []), ...(cases[key] ?? [])];
		const project = (out.projects[key] = {
			chunks: r.chunks,
			partial: r.partial,
			indexMs: r.ms,
			graphMs: g.ms,
			graphPartial: g.partial,
			edges: g.edges.length,
			verifiedCalls: g.edges.filter(
				(e) => e.type === "calls" && e.status === "verified",
			).length,
		});
		const q = {
			scope: i.scope,
			text: rows[0][0],
			budget: 1000,
			mode: "hybrid",
			timeoutMs: 600000,
		};
		const profile = { ...localModel.profile };
		let done = 0;
		for await (const result of engine.progressive({
			...q,
			progress: (n) => {
				done = n;
			},
		})) {
			if (result.mode === "sparse" && !result.fallback) {
				project.firstMs = performance.now() - t;
				continue;
			}
			if (!result.stats) throw Error(key + " " + result.fallback);
			project.cold = { ...result.stats, done, ms: result.ms };
		}
		project.profile = Object.fromEntries(
			Object.entries(profile).map(([k, v]) => [k, localModel.profile[k] - v]),
		);
		const auto = await investigateOffline(registry);
		project.auto = {
			status: auto.project.status,
			stop: auto.stop,
			calls: auto.history.length,
			corrective: auto.history.filter((x) => x.corrective).length,
			tokens: 8000 - auto.remaining.tokens,
			ms: auto.duration,
		};
		for (const [text, ...labels] of rows) {
			const query = { ...q, text };
			const entry = { key, text, labels, methods: {} };
			const ranks = (list) =>
				labels.map((label) => {
					const [p, n] = label.split(":");
					return (
						list.findIndex(
							(c) => c.path === p && c.start <= +n && c.end >= +n,
						) + 1
					);
				});
			for (const mode of ["sparse", "dense", "hybrid", "graph", "offline"]) {
				const start = performance.now();
				let list,
					calls = 0,
					corrective = 0,
					before = [],
					spent = 0;
				if (mode === "offline") {
					const run = await investigateOffline(registry, {
						query: text,
						limits: { tokens: 1250 },
					});
					if (run.history.some((h) => h.fallback))
						throw Error("unexpected fallback");
					list = run.evidence.map((c) => g.chunks.get(c.id)).slice(0, 10);
					calls = run.history.length;
					corrective = run.history.filter((h) => h.corrective).length;
					before = ranks(run.history[0].refs.map((id) => g.chunks.get(id)));
					spent = 1250 - run.remaining.tokens;
				} else {
					const res =
						mode === "graph"
							? await g.search(engine, query)
							: await engine.search({ ...query, mode });
					if (res.fallback) throw Error(res.fallback);
					list = res.results;
				}
				const ms = performance.now() - start,
					tokens = list.reduce((n, c) => n + c.tokens, 0);
				if (tokens > 1000 || spent > 1000) throw Error("budget");
				entry.methods[mode] = {
					ranks: ranks(list),
					status: assess(text, list).status,
					ms,
					calls,
					corrective,
					before,
					tokens,
					spent,
					refs: list.map((c) => c.path + ":" + c.start + "-" + c.end),
				};
			}
			if (key === "cli" && labels.length) {
				const wide = await engine.search({
					...query,
					budget: 100000,
					topK: 100,
					candidates: 100,
				});
				entry.wideRanks = ranks(wide.results);
			}
			out.queries.push(entry);
		}
		console.error(key, r.chunks, project.cold.indexingMs);
		out.peakKiB = process.resourceUsage().maxRSS;
		fs.writeFileSync(
			resolve(dir, "benchmark.json"),
			JSON.stringify(out, null, 2),
		);
	}
}
main().catch((e) => {
	console.error(e.message);
	process.exitCode = 1;
});
