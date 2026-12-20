// Offline only. Factual scoring requires a reviewer, not keyword matching.
const fs = require("node:fs");
const { resolve } = require("node:path");
const { scan } = require("../dist/scan");
const { defaults, prepare } = require("../dist/ai/context");
const {
	intelligence,
	project,
	moduleSchema,
	validate,
	references,
	reference,
} = require("../dist/ai/schema");
const expectations = {
	library: [
		"integer day guard",
		"ceiling from imported limit",
		"parameterized loan update",
		"PATCH success status",
	],
	web: ["case-insensitive search", "open-only toggle", "local issue list"],
	api: [
		"quantity validation",
		"parameterized SQLite writes",
		"404 on missing SKU",
	],
	ml: [
		"stratified Iris split",
		"scaled logistic regression",
		"held-out scoring without a measured result",
	],
	orders: [
		"integer quantity checks",
		"member discount",
		"combined reservation before stock change",
		"receipt reuse by order ID",
	],
};
function score(name, input, review) {
	if (!Object.hasOwn(expectations, name)) throw Error("Unknown fixture");
	const {
		analysisMetadata: m,
		moduleSummaries,
		detectedFacts = [],
		schemaVersion,
		...analysis
	} = intelligence.parse(input);
	if (m.mode === "basic" || m.mode === "partial")
		throw Error("Incomplete AI analysis");
	const p = prepare(
		scan(
			resolve(
				__dirname,
				"../../fixtures",
				name === "library" ? "heldout" : "benchmark",
				name,
			),
		),
		defaults,
	);
	if (m.repositoryFingerprint !== p.fingerprint)
		throw Error("Fixture mismatch");
	const chunks = p.batches.flat();
	validate(project, JSON.stringify(analysis), chunks);
	for (const summary of moduleSummaries)
		validate(moduleSchema, JSON.stringify(summary), chunks);
	for (const fact of detectedFacts) {
		const r = reference.parse(fact.evidence);
		if (
			!chunks.some(
				(c) =>
					c.path === r.path &&
					c.startLine <= r.startLine &&
					r.startLine <= r.endLine &&
					r.endLine <= c.endLine,
			)
		)
			throw Error("Invalid local reference");
	}
	const expected = expectations[name];
	const metrics = {
		schema: true,
		evidence: true,
		references: references(analysis).length,
		expected,
		latencyMs: m.durationMs,
		estimated: m.estimatedInputTokens,
		input: m.inputTokens,
		output: m.outputTokens,
		requests: m.apiRequests,
		requestSuccess:
			m.apiRequests && m.attempts
				? m.attempts.filter((a) => a.valid).length / m.apiRequests
				: null,
	};
	if (!review) return metrics;
	const { supported, unsupported, covered } = review;
	if (
		![supported, unsupported, covered].every(
			(n) => Number.isSafeInteger(n) && n >= 0,
		) ||
		covered > expected.length
	)
		throw Error("Invalid review");
	return {
		...metrics,
		unsupported,
		accuracy:
			supported + unsupported ? supported / (supported + unsupported) : null,
		featureCoverage: covered / expected.length,
	};
}
module.exports = { score };
if (require.main === module) {
	const [name, path, ...counts] = process.argv.slice(2);
	try {
		const [supported, unsupported, covered] = counts.map(Number);
		console.log(
			score(
				name,
				JSON.parse(fs.readFileSync(path, "utf8")),
				counts.length ? { supported, unsupported, covered } : undefined,
			),
		);
	} catch {
		console.error(
			"Check fixture name, report schema, fingerprint, evidence and optional review counts.",
		);
		process.exitCode = 1;
	}
}
