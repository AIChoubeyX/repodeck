// Source anchors manually checked against fixtures, independent of scores.
// One relevant unit per distinct path:line in a query. DSA is a negative control.
const { resolve } = require("node:path");
const { RepositoryIndex } = require("../dist/retrieval");
const { preview } = require("../dist/init");
const { intelligence } = require("../dist/semantic");
const cases = require("./cases.cjs");
const budget = 1000;
const out = { budget, projects: {}, queries: [], totals: {} };
for (const [key, qs] of Object.entries(cases)) {
	const root = resolve(__dirname, "../../fixtures/quality", key);
	const index = new RepositoryIndex(root);
	const { files, heapGrowth, indexBytes, ms, chunks, partial, exclusions } =
		index.refresh();
	const all = index.chunks();
	const data = preview(root);
	out.projects[key] = {
		files: files.map((f) => f.path),
		heapGrowth,
		indexBytes,
		ms,
		chunks,
		partial,
		exclusions,
		eligibility: intelligence(data).eligibility.status,
	};
	const ranges = [...data.findings, ...data.metrics.investigation.facts];
	const pool = new Set();
	let remaining = budget;
	for (const r of ranges) {
		const item = all.find(
			(c) => c.path === r.path && c.start <= r.line && c.end >= r.line,
		);
		if (item && !pool.has(item) && item.tokens <= remaining) {
			pool.add(item);
			remaining -= item.tokens;
		}
	}
	for (const [text, ...labels] of qs) {
		const { results, ms } = index.search({ text, scope: index.scope, budget });
		const ref = (c) => c.path + ":" + c.start + "-" + c.end;
		const hit = (list, label) =>
			list.findIndex(
				(c) =>
					c.path === label.split(":")[0] &&
					c.start <= Number(label.split(":")[1]) &&
					c.end >= Number(label.split(":")[1]),
			);
		const entry = { key, text, labels, ms };
		for (const [name, list] of [
			["v2", [...pool].slice(0, 10)],
			["v3", results],
		]) {
			const ranks = labels.map((l) => hit(list, l) + 1);
			const first = ranks.filter(Boolean).sort((a, b) => a - b)[0];
			out.totals[name] ??= {
				queries: 0,
				labels: 0,
				covered: 0,
				hit5: 0,
				hit10: 0,
				slots: 0,
				rr: 0,
				answered: 0,
			};
			const stats = out.totals[name];
			stats.queries++;
			stats.labels += labels.length;
			stats.slots += 5;
			stats.covered += labels.filter(
				(l) => hit(name === "v2" ? [...pool] : all, l) >= 0,
			).length;
			stats.hit5 += ranks.filter((r) => r && r <= 5).length;
			stats.hit10 += ranks.filter(Boolean).length;
			stats.rr += first ? 1 / first : 0;
			stats.answered += first ? 1 : 0;
			entry[name] = { ranks, results: list.map(ref) };
		}
		out.queries.push(entry);
	}
}
console.log(JSON.stringify(out, null, 2));
