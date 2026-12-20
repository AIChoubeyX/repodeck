const test = require("node:test");
const assert = require("node:assert/strict");
const { prepare, defaults } = require("../dist/ai/context");
const { AnalysisService } = require("../dist/ai/service");
const { small } = require("../dist/ai/policy");
const { inventory } = require("../dist/ai/evidence");
const { Draft } = require("../dist/ai/contract");
const { project, intelligence } = require("../dist/ai/schema");
const { prioritize } = require("../dist/ai/review");
const { scan } = require("../dist/scan");
const g = {
	key: "mock-private-key",
	model: small,
	freeTier: true,
	approved: true,
};
const library = prepare(scan("../fixtures/heldout/library"), defaults);
const reply = (data) => ({ text: JSON.stringify(data) });
const ids = (plan, path) =>
	[...inventory(plan.batches.flat())]
		.filter(([, v]) => v.ref.path === path)
		.map(([id]) => id);
const [first, second] = ids(library, "index.ts");
const overview = { text: "Loan renewal", ids: [first] };
const guard = {
	kind: "logic",
	name: "Renewal",
	text: "Checks integer days",
	ids: [first],
};
const unavailable = {
	...guard,
	name: "Renewal limit",
	text: "The renewal ceiling is 21",
	ids: [second],
};
test("defect assessment is omitted without a speculative reviewer or correction", async () => {
	const p = prepare(scan("../fixtures/heldout/weather"), defaults);
	const refs = ids(p, "forecast.py");
	const r = await new AnalysisService({}, {}, async () =>
		reply({
			overview: { text: "Ridge regression", ids: refs },
			findings: [
				{
					kind: "logic",
					name: "Incorrect train_test_split usage",
					text: "The code assigns outputs incorrectly and trains on mismatched data.",
					ids: refs,
				},
			],
		}),
	).run("user", p, [g]);
	assert.equal(r.analysisMetadata.mode, "partial");
	assert.equal(r.analysisMetadata.apiRequests, 1);
	assert.equal(r.analysisMetadata.attempts[0].failure, "unsolicited_diagnosis");
	assert.equal(r.technicalImplementation.length, 0);
	assert.ok(r.detectedFacts.some((f) => f.name.includes("shuffle=False")));
});
test("named imported ceiling becomes an extra validated citation without a retry", async () => {
	const r = await new AnalysisService({}, {}, async () =>
		reply({ overview, findings: [{ ...unavailable, ids: [first] }] }),
	).run("user", library, [g]);
	assert.equal(r.analysisMetadata.apiRequests, 1);
	assert.equal(r.analysisMetadata.mode, "ai");
	assert.deepEqual(
		r.technicalImplementation[0].evidence.map((e) => e.path),
		["index.ts", "limits.ts"],
	);
	assert.equal(r.technicalImplementation[0].origin, "ai");
});
test("unapproved constants are never looked up on disk", () => {
	const d = new Draft(
		library.batches.flat().filter((c) => c.path === "index.ts"),
	);
	assert.throws(
		() =>
			d.accept(
				JSON.stringify({
					overview,
					findings: [{ ...unavailable, ids: [first] }],
				}),
				false,
			),
		/unverified_metric/,
	);
	assert.equal(d.build(project).technicalImplementation.length, 0);
});
test("route registration is resolved across adjacent blocks", () => {
	const d = new Draft(library.batches.flat());
	d.accept(
		JSON.stringify({
			overview,
			findings: [
				{
					kind: "workflow",
					name: "PATCH /loans",
					text: "Responds with HTTP 204",
					ids: [second],
				},
			],
		}),
		false,
	);
	assert.deepEqual(
		d
			.build(project)
			.workflows[0].evidence.map((e) => e.startLine)
			.sort((a, b) => a - b),
		[1, 9],
	);
});
test("a direct handler reference resolves an aliased named export within supplied chunks", () => {
	const chunks = [
		{
			path: "routes.ts",
			content:
				'import { check as handler } from "./checks"\nrouter.post("/run",handler)',
			startLine: 1,
			endLine: 2,
		},
		{
			path: "checks.ts",
			content:
				"export function check(days:number){ if(!Number.isInteger(days)) throw Error() }",
			startLine: 1,
			endLine: 1,
		},
	];
	const key = [...inventory(chunks).keys()][0];
	const d = new Draft(chunks);
	d.accept(
		JSON.stringify({
			overview: { text: "Run endpoint", ids: [key] },
			findings: [{ ...guard, name: "POST /run", ids: [key] }],
		}),
		false,
	);
	assert.equal(
		d.build(project).technicalImplementation[0].evidence[1].path,
		"checks.ts",
	);
});
test("correction targets the rejected subject and keeps accepted explanations", async () => {
	let count = 0;
	const p = prepare(scan("../fixtures/benchmark/ml"), defaults);
	const code = ids(p, "app.py"),
		manifest = ids(p, "requirements.txt");
	const claim = {
		kind: "logic",
		name: "Dependencies",
		text: "Streamlit dependency",
		ids: [code[0]],
	};
	const valid = {
		kind: "workflow",
		name: "Model",
		text: "Model training",
		ids: [code[1]],
	};
	const r = await new AnalysisService({}, {}, async (_, body) => {
		if (!count++)
			return reply({
				overview: { text: "Iris model", ids: code },
				findings: [claim, valid],
			});
		const [item] = JSON.parse(body.messages[1].content);
		assert.deepEqual(item.repair[0], {
			subject: "Dependencies",
			reason: "incompatible_evidence",
			needed: "dependency manifest",
			ids: [code[0], ...manifest],
		});
		return reply({ findings: [{ ...claim, ids: manifest }] });
	}).run("u", p, [g]);
	assert.equal(r.workflows[0].description, valid.text);
	assert.equal(r.technicalImplementation.length, 1);
	assert.equal(r.analysisMetadata.mode, "ai");
	assert.equal(count, 2);
});
test("a different subject on correction is dropped even with real evidence", async () => {
	let n = 0;
	const r = await new AnalysisService({}, {}, async () =>
		n++
			? reply({
					findings: [
						{
							...guard,
							name: "Database storage",
							text: "Updates loan rows",
							ids: [second],
						},
					],
				})
			: reply({
					overview,
					findings: [guard, { ...unavailable, ids: ["unknown"] }],
				}),
	).run("u", library, [g]);
	assert.equal(n, 2);
	assert.equal(r.analysisMetadata.mode, "partial");
	assert.equal(r.analysisMetadata.attempts[1].failure, "changed_subject");
	assert.deepEqual(
		r.technicalImplementation.map((c) => c.name),
		["Renewal"],
	);
});
test("one ranking group preserves every distinct supporting fact ID", () => {
	const fact = {
		id: "one",
		kind: "behavior",
		name: "Returns JSX markup",
		evidence: { path: "a.tsx" },
	};
	const ranked = prioritize([
		fact,
		fact,
		{ ...fact, id: "two", evidence: { path: "b.tsx" } },
		{ ...fact, id: "three", kind: "route", name: "GET /accounts" },
		{ ...fact, id: "four", kind: "schema", name: "accounts" },
	]);
	assert.deepEqual(
		ranked.map((g) => g.category),
		["api", "data", "detail"],
	);
	assert.deepEqual(ranked[2].factIds, ["one", "two"]);
});
test("failed AI keeps ranked local evidence and accurate processing status", async () => {
	const p = { ...library, limits: { ...defaults, maxRequests: 1 } };
	const r = await new AnalysisService({}, {}, async () => ({ text: "{" })).run(
		"u",
		p,
		[g],
		{ basicOnFailure: true },
	);
	const m = r.analysisMetadata;
	assert.equal(m.mode, "basic");
	assert.equal(m.apiRequests, 1);
	assert.equal(r.overview.description, null);
	assert.equal(m.reviewGroups[0].category, "api");
	assert.deepEqual(
		new Set(m.reviewGroups.flatMap((g) => g.factIds)),
		new Set(r.detectedFacts.map((f) => f.id)),
	);
	assert.ok(r.features.every((f) => f.origin === "local"));
	assert.ok(intelligence.safeParse(r).success);
});

test("uncertainty remains distinct from a local pattern and AI explanation", async () => {
	const r = await new AnalysisService({}, {}, async () =>
		reply({
			overview,
			findings: [
				guard,
				{
					...guard,
					kind: "inference",
					name: "Loan policy",
					text: "Suggests a renewal limit",
				},
			],
		}),
	).run("u", library, [g]);
	assert.deepEqual(
		r.technicalImplementation.map((f) => f.origin),
		["ai", "uncertain"],
	);
	assert.equal(r.apiEndpoints[0].origin, "local");
	assert.equal(r.analysisMetadata.mode, "ai");
	assert.ok(
		intelligence.safeParse(require("../../mock-intelligence.json")).success,
	);
});
