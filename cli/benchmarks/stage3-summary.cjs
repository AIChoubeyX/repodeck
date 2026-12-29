// Label-based recall. Count one relevant result per rank for precision.
const { resolve } = require("node:path");
const fs = require("node:fs");
const dir = resolve(__dirname, "../../.repodeck-local/v3/stage3");
const { queries, projects, peakKiB } = JSON.parse(
	fs.readFileSync(resolve(dir, "benchmark.json")),
);
const summary = { peakKiB, groups: {} };
const filters = {
	all: () => true,
	original: (r) => !["transit", "exercises"].includes(r.key),
	development: (r) =>
		["harvest", "loans", "forecast", "expenses", "dispatch"].includes(r.key),
	heldout: (r) => ["heldout", "auth", "cli"].includes(r.key),
	repodeck: (r) => ["auth", "cli"].includes(r.key),
	multihop: (r) => r.key === "transit",
	crossFile: (r) => new Set(r.labels.map((l) => l.split(":")[0])).size > 1,
	identifier: (r) =>
		/^\w+$/.test(r.text) || /deleteLoan|filterShipments/.test(r.text),
};
for (const [group, include] of Object.entries(filters)) {
	const rows = queries.filter(include);
	const stats = (summary.groups[group] = {});
	for (const name of Object.keys(queries[0].methods)) {
		const result = (stats[name] = {
			queries: 0,
			labels: 0,
			hit5: 0,
			hit10: 0,
			precisionHits: 0,
			slots: 0,
			rr: 0,
			complete: 0,
			negative: 0,
			abstained: 0,
			rejected: 0,
			ms: 0,
			tokens: 0,
			spent: 0,
			calls: 0,
			corrections: 0,
			correctedQueries: 0,
			improved: 0,
			before: 0,
		});
		for (const row of rows) {
			const m = row.methods[name];
			if (!row.labels.length) {
				result.negative++;
				if (m.status === "insufficient") result.abstained++;
				continue;
			}
			result.queries++;
			if (m.status === "insufficient") result.rejected++;
			result.labels += row.labels.length;
			const hits = m.ranks.filter(Boolean);
			result.hit10 += hits.length;
			result.hit5 += hits.filter((x) => x <= 5).length;
			result.precisionHits += new Set(hits.filter((x) => x <= 5)).size;
			result.slots += 5;
			result.rr += hits.length ? 1 / Math.min(...hits) : 0;
			if (hits.length === row.labels.length) result.complete++;
			result.ms += m.ms;
			result.tokens += m.tokens;
			result.calls += m.calls;
			result.spent += m.spent;
			result.corrections += m.corrective;
			if (m.corrective) {
				result.correctedQueries++;
				if (hits.length > m.before.filter(Boolean).length) result.improved++;
			}
			result.before += m.before.filter(Boolean).length;
		}
	}
}
summary.auto = Object.fromEntries(
	Object.entries(projects).map(([k, v]) => [k, v.auto]),
);
fs.writeFileSync(
	resolve(dir, "summary.json"),
	JSON.stringify(summary, null, 2),
);
