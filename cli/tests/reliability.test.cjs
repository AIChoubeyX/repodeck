const test = require("node:test");
const assert = require("node:assert/strict");
const { scan } = require("../dist/scan");
const { prepare, defaults } = require("../dist/ai/context");
const { inventory } = require("../dist/ai/evidence");
const { facts } = require("../dist/ai/facts");
const { basic } = require("../dist/ai/intelligence");
const { AnalysisService } = require("../dist/ai/service");
const { candidates } = require("../dist/ai/command");
const { small, large, qwen } = require("../dist/ai/policy");
const { Failure } = require("../dist/ai/client");
const { intelligence } = require("../dist/ai/schema");
const { request } = require("../dist/ai/prompts");
const plan = prepare(scan("../fixtures/heldout/library"), defaults);
const chunks = plan.batches.flat();
const [id, block] = [...inventory(chunks)].find(([, v]) =>
	v.snippet.includes("renew"),
);
const overview = { text: "Lending", ids: [id] };
const row = {
	kind: "logic",
	name: "Renew",
	text: "Checks integer days",
	ids: [id],
};
const mock = (data) => ({ text: JSON.stringify(data) });
const g = {
	model: small,
	key: "local-only-test",
	approved: true,
	freeTier: true,
};
const alt = { ...g, model: large };
const options = { basicOnFailure: true };
test("source blocks preserve snippets and use repeatable IDs in a compact schema", () => {
	assert.deepEqual(
		Object.keys(
			request("direct", chunks).response_format.json_schema.schema.properties,
		),
		["overview", "findings"],
	);
	assert.equal(inventory(chunks).get(id).snippet, block.snippet);
	assert.deepEqual(facts(chunks), facts(chunks));
	assert.ok(facts(chunks).every((f) => f.id));
});
test("held-out library detects imports, guards, classes, queries and handlers without comment routes", () => {
	const r = basic(plan);
	const names = r.detectedFacts.map((f) => f.name).join("\n");
	for (const pattern of [
		/limits/,
		/Integer validation/,
		/Lending/,
		/renew/,
		/Parameterized SQL UPDATE/,
		/PATCH \/loans/,
		/Error path/,
	])
		assert.match(names, pattern);
	assert.doesNotMatch(names, /fiction/);
	assert.ok(r.analysisMetadata.behaviorCoverage.identified >= 5);
	assert.equal(r.analysisMetadata.mode, "basic");
	assert.ok(intelligence.safeParse(r).success);
});
test("held-out weather keeps split options, pipeline and score arguments without executing it", () => {
	const p = prepare(scan("../fixtures/heldout/weather"), defaults);
	const names = facts(p.batches.flat())
		.map((f) => f.name)
		.join("\n");
	assert.match(names, /shuffle=False/);
	assert.match(names, /Ridge\(alpha=2\)/);
	assert.match(names, /score\(check, truth\)/);
	if (process.env.REPODECK_PYTHON)
		assert.match(names, /Error path: raise RuntimeError/);
});
test("task preferences select a targeted correction and preserve valid rows", async () => {
	const calls = [];
	const service = new AnalysisService(
		{},
		{ business: { [large]: 2 }, correction: { [small]: 4 } },
		async (c, body) => {
			calls.push(c.model);
			if (calls.length === 1)
				return mock({
					overview,
					findings: [row, { ...row, ids: ["unknown"] }],
				});
			assert.doesNotMatch(body.messages[0].content, /overview/);
			return mock({ findings: [{ ...row, name: "Bounds" }] });
		},
	);
	const r = await service.run("a", plan, [g, alt]);
	assert.deepEqual(calls, [large, small]);
	assert.equal(r.analysisMetadata.attempts[0].failure, "unknown_evidence");
	assert.deepEqual(r.overview.evidence, [block.ref]);
	assert.equal(r.technicalImplementation.length, 2);
	assert.ok(r.apiEndpoints.length);
	assert.equal(r.analysisMetadata.mode, "ai");
});
test("budget exhaustion retains only supported portions, never caches partial AI", async () => {
	let count = 0;
	const s = new AnalysisService({}, {}, async () => {
		count++;
		return mock({ overview, findings: [{ ...row, text: "Uses Redis" }] });
	});
	for (let i = 0; i < 2; i++) {
		const r = await s.run(
			"a",
			{ ...plan, limits: { ...defaults, maxRequests: 1 } },
			[g],
			options,
		);
		assert.equal(r.analysisMetadata.mode, "partial");
		assert.equal(r.technicalImplementation.length, 0);
		assert.deepEqual(r.analysisMetadata.unavailable, ["direct findings"]);
	}
	assert.equal(count, 2);
});
test("unavailable routes yield labeled local facts with no speculative transfers", async () => {
	let calls = 0;
	const s = new AnalysisService({}, {}, async () => {
		calls++;
		throw new Failure("offline", undefined, false, "auth");
	});
	for (const pool of [[], [g, alt]]) {
		const r = await s.run("a", plan, pool, options);
		assert.equal(r.analysisMetadata.mode, "basic");
		assert.equal(r.analysisMetadata.apiRequests, pool.length ? 1 : 0);
		assert.equal(r.overview.description, null);
		assert.ok(r.apiEndpoints.length);
	}
	assert.equal(calls, 1);
});
test("opt-in Qwen shares Groq allowance, Gemini still requires explicit public input", async () => {
	assert.deepEqual(
		candidates(g).map((c) => c.model),
		[small],
	);
	assert.deepEqual(
		candidates(g, "qwen").map((c) => c.model),
		[qwen],
	);
	assert.throws(() => candidates(g, "qwen,gemini"), /public-source/);
	let calls = 0;
	const service = new AnalysisService({ providerRequests: 1 }, {}, async () => {
		calls++;
		return mock({ overview, findings: [row] });
	});
	await service.run("x", plan, [g]);
	assert.equal(
		(await service.run("y", plan, [{ ...g, model: qwen }], options))
			.analysisMetadata.mode,
		"basic",
	);
	assert.equal(calls, 1);
});

test("Qwen instruct configuration and optional reasoning telemetry", async (t) => {
	const { send } = require("../dist/ai/client");
	t.mock.method(global, "fetch", async (_, init) => {
		assert.equal(JSON.parse(init.body).reasoning_effort, "none");
		return Response.json({
			choices: [{ message: { content: "{}" } }],
			usage: {
				prompt_tokens: 42,
				completion_tokens: 10,
				completion_tokens_details: { reasoning_tokens: 0 },
			},
		});
	});
	const r = await send({ ...g, model: qwen }, request("direct", chunks), 400);
	assert.equal(r.reasoning, 0);
});
test("failed synthesis keeps validated module rows separate from a complete AI report", async () => {
	const p = { ...plan, stage: "batch", batches: chunks.map((c) => [c]) };
	const r = await new AnalysisService({}, {}, async (_, body) => {
		const [item] = JSON.parse(body.messages[1].content);
		if (!item.blocks) return { text: "{" };
		return mock({
			findings: [
				{
					...row,
					name: item.path,
					text:
						item.path === "limits.ts"
							? "Exports a fixed ceiling of 21"
							: row.text,
					ids: [Object.keys(item.blocks)[0]],
				},
			],
		});
	}).run("a", p, [g], options);
	assert.equal(r.analysisMetadata.mode, "partial");
	assert.equal(r.moduleSummaries.length, chunks.length);
	assert.equal(r.overview.description, null);
	assert.ok(r.technicalImplementation.length);
});

test("held-out reviewer excludes basic and incomplete AI reports", async () => {
	const { score } = require("./score.cjs");
	assert.throws(() => score("library", basic(plan)), /Incomplete/);
	const r = await new AnalysisService({}, {}, async () =>
		mock({ overview, findings: [row] }),
	).run("local", plan, [g]);
	assert.equal(
		score("library", r, { supported: 1, unsupported: 0, covered: 1 })
			.featureCoverage,
		0.25,
	);
});
