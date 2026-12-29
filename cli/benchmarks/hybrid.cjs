const { resolve } = require("node:path");
const { writeFileSync, mkdirSync } = require("node:fs");
const { RepositoryIndex } = require("../dist/retrieval");
const { HybridIndex } = require("../dist/hybrid");
const { localModel } = require("../dist/embedding");
const { preview } = require("../dist/init");
const original = require("./cases.cjs");
const extra = {
	forecast: [
		["Which observations with incomplete fields get removed?", "train.py:6"],
		["How are rows with null entries cleaned?", "train.py:6"],
		["Where is the regression fitted to training samples?", "train.py:10"],
		["train_test_split", "train.py:7"],
	],
	harvest: [
		["recordHarvest", "src/service.ts:4"],
		["Where does the server persist fruit yields?", "src/service.ts:6"],
		["Who calculates payroll tax?"],
	],
	loans: [
		["deleteLoan", "service.ts:9"],
		["What stops a malformed checkout?", "service.ts:5"],
	],
	dispatch: [
		[
			"How are pending notifications processed in the background?",
			"worker.ts:3",
			"worker.ts:4",
		],
		["setInterval", "worker.ts:2"],
	],
	heldout: [["Which deliveries match a municipality?", "index.py:4"]],
	auth: [
		["Where does signing out happen?", "LogoutButton.tsx:19"],
		["Where are revoked identity tokens checked?", "session.ts:46"],
		["email_verified", "identity.ts:5"],
	],
	cli: [
		["How are stable evidence identifiers constructed?", "chunks.ts:264"],
		[
			"Where are excessively large model requests rejected?",
			"ai/context.ts:35",
		],
		["Where does the terminal poll for user approval?", "init.ts:385"],
		["roleOf", "chunks.ts:30"],
		["How is an MRI segmented?"],
	],
};
const dir = resolve(__dirname, "../../.repodeck-local/v3/stage2");
const budget = 1000;
const hit = (list, l) =>
	list.findIndex((c) => {
		const [p, n] = l.split(":");
		return c.path === p && c.start <= +n && c.end >= +n;
	}) + 1;
async function main() {
	const cpu = process.cpuUsage(),
		start = performance.now();
	const out = {
		budget,
		initialRSS: process.memoryUsage().rss,
		projects: {},
		queries: [],
		metrics: {},
	};
	await localModel.init();
	out.initMs = localModel.initMs;
	for (const key of new Set([
		...Object.keys(original),
		...Object.keys(extra),
	])) {
		const root = resolve(
			__dirname,
			{ auth: "../../web/src/modules/auth", cli: "../src" }[key] ??
				"../../fixtures/quality/" + key,
		);
		const index = new RepositoryIndex(root),
			{ chunks, partial, ms } = index.refresh(),
			all = index.chunks();
		const project = (out.projects[key] = { chunks, partial, ms });
		const data = preview(root),
			pool = new Set();
		let left = budget;
		for (const r of [...data.findings, ...data.metrics.investigation.facts]) {
			const c = all[hit(all, r.path + ":" + r.line) - 1];
			if (c && !pool.has(c) && c.tokens <= left) {
				pool.add(c);
				left -= c.tokens;
			}
		}
		const rows = [...(original[key] ?? []), ...(extra[key] ?? [])].map(
			([text, ...labels], i) => ({
				key,
				text,
				labels,
				relevantChunks: relevant(all, labels),
				group: !labels.length
					? "negative"
					: /^\w+$/.test(text) || /deleteLoan|filterShipments/.test(text)
						? "identifier"
						: "concept",
				stage1: i < (original[key]?.length ?? 0),
				heldout: ["heldout", "cli", "auth"].includes(key),
				methods: {},
			}),
		);
		if (!rows.length) continue;
		for (const representation of ["source", "metadata"]) {
			const engine = new HybridIndex(index);
			const windows = localModel.windows;
			const cold = await engine.search({
				text: rows[0].text,
				scope: index.scope,
				mode: "hybrid",
				representation,
				budget,
				timeoutMs: 600000,
			});
			if (!cold.stats) throw Error(key + " " + cold.fallback);
			project[representation] = {
				...cold.stats,
				coldMs: cold.ms,
				windows: localModel.windows - windows,
			};
			for (const row of rows) {
				const q = { text: row.text, scope: index.scope, budget };
				function record(name, list, coverage, ms, stats) {
					row.methods[name] = {
						ms,
						scanMs: stats?.scanMs,
						hits: stats?.hits,
						covered: row.labels.filter((l) => hit(coverage, l)).length,
						ranks: row.labels.map((l) => hit(list, l)),
						refs: list.map((c) => c.path + ":" + c.start + "-" + c.end),
					};
				}
				if (representation === "source") {
					record("v2", [...pool].slice(0, 10), [...pool]);
					const s = index.search(q);
					record("sparse", s.results, all, s.ms);
				}
				for (const mode of ["dense", "hybrid"]) {
					const result = await engine.search({ ...q, mode, representation });
					if (!result.stats) throw Error(result.fallback);
					record(
						mode + "_" + representation,
						result.results,
						all,
						result.ms,
						result.stats,
					);
				}
			}
		}
		out.queries.push(...rows);
		console.error(key, chunks);
	}
	summarize(out);
	out.cpu = process.cpuUsage(cpu);
	out.elapsed = performance.now() - start;
	out.peakKiB = process.resourceUsage().maxRSS;
	mkdirSync(dir, { recursive: true });
	writeFileSync(resolve(dir, "benchmark.json"), JSON.stringify(out, null, 2));
}
if (require.main === module)
	main().catch((e) => {
		console.error(e.message);
		process.exitCode = 1;
	});
function relevant(all, labels) {
	return new Set(labels.map((l) => hit(all, l) || l)).size;
}
function summarize(out) {
	for (const group of [
		"all",
		"stage1",
		"heldout",
		"identifier",
		"concept",
		"negative",
		"real",
	]) {
		const totals = (out.metrics[group] = {});
		for (const row of out.queries) {
			if (
				group === "negative"
					? row.labels.length
					: !row.labels.length ||
						!(
							group === "all" ||
							row[group] ||
							group === row.group ||
							(group === "real" && ["cli", "auth"].includes(row.key))
						)
			)
				continue;
			for (const [name, r] of Object.entries(row.methods)) {
				const t = (totals[name] ??= {
					n: 0,
					labels: 0,
					covered: 0,
					r5: 0,
					r10: 0,
					p5: 0,
					p10: 0,
					rr: 0,
					returned: 0,
					ms: 0,
					scan: 0,
					ndcg: 0,
				});
				t.n++;
				t.labels += row.labels.length;
				t.covered += r.covered;
				t.ms += r.ms ?? 0;
				t.scan += r.scanMs ?? 0;
				const ranks = r.ranks.filter(Boolean);
				t.r5 += ranks.filter((x) => x <= 5).length;
				t.r10 += ranks.length;
				const distinct = [...new Set(ranks)];
				t.p5 += distinct.filter((x) => x <= 5).length;
				t.p10 += distinct.length;
				t.rr += ranks.length ? 1 / Math.min(...ranks) : 0;
				t.returned += Number(!!r.refs.length);
				const dcg = (xs) => xs.reduce((s, x) => s + 1 / Math.log2(x + 1), 0);
				const ideal = Array(row.relevantChunks);
				t.ndcg +=
					dcg(distinct) / (dcg(Array.from(ideal, (_, i) => i + 1)) || 1);
			}
		}
	}
}
module.exports = { summarize, relevant, extra };
