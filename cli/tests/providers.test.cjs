const test = require("node:test");
const assert = require("node:assert/strict");
const { AnalysisService, identity } = require("../dist/ai/service");
const { Router, gemini, groq } = require("../dist/ai/providers");
const { small, large, flash, resetMs } = require("../dist/ai/policy");
const { Failure } = require("../dist/ai/client");
const { candidates } = require("../dist/ai/command");
const { prepare, defaults } = require("../dist/ai/context");
const { request } = require("../dist/ai/prompts");
const { intelligence, validate, project } = require("../dist/ai/schema");
const { scan } = require("../dist/scan");
const { facts, reconcile } = require("../dist/ai/facts");
const sample = require("../../sample.json");
const plan = prepare(sample, defaults);
const g = {
	provider: "groq",
	model: small,
	approved: true,
	key: "mock-local-only",
	freeTier: true,
};
const alt = { ...g, model: large };
const google = {
	...g,
	provider: "gemini",
	model: flash,
	publicSource: true,
	geminiEligible: true,
};
const msg = request("direct", plan.batches.flat());
const blank = {
	projectName: null,
	overview: {
		description: null,
		problemStatement: null,
		objectives: [],
		intendedUsers: [],
		applicationType: null,
		evidence: [],
	},
	technologyStack: [],
	features: [],
	architecture: { description: null, components: [], connections: [] },
	workflows: [],
	technicalImplementation: [],
	apiEndpoints: [],
	dataModels: [],
	securityMechanisms: [],
	evaluationMetrics: [],
	limitations: [],
};
function reply(body) {
	const [first] = JSON.parse(body.messages[1].content);
	return {
		text: JSON.stringify({
			overview: {
				text: "Demo",
				ids: first.ids ?? [Object.keys(first.blocks)[0]],
			},
			findings: [],
		}),
	};
}
const good = reply(msg);
test("Gemini native JSON schema, hidden thoughts, usage and safe request ID", async (t) => {
	const fake = t.mock.method(global, "fetch", async (url, init) => {
		assert.ok(url.endsWith(`${flash}:generateContent`));
		assert.ok(!url.includes(g.key));
		assert.equal(init.headers["x-goog-api-key"], g.key);
		const payload = JSON.parse(init.body);
		assert.equal(payload.contents[0].parts[0].text, msg.messages[1].content);
		assert.equal(
			Boolean(payload.generationConfig.responseJsonSchema),
			fake.mock.callCount() === 0,
		);
		return Response.json({
			responseId: "reply0",
			candidates: [
				{
					finishReason: "STOP",
					content: {
						parts: [{ thought: true, text: "private" }, { text: good.text }],
					},
				},
			],
			usageMetadata: {
				promptTokenCount: 30,
				candidatesTokenCount: 10,
				thoughtsTokenCount: 5,
			},
		});
	});
	const reply = await gemini.send(google, msg, 300);
	assert.equal(reply.text, good.text);
	assert.equal(reply.usage.completion_tokens, 15);
	assert.equal(reply.requestId, "reply0");
	assert.equal(reply.finishReason, "STOP");
	await gemini.send(google, request("direct", plan.batches.flat(), true), 300);
});
test("Gemini invalid envelopes and credentials are sanitized", async (t) => {
	const fake = t.mock.method(global, "fetch", async () =>
		Response.json({ error: { message: g.key } }, { status: 403 }),
	);
	await assert.rejects(
		gemini.send(google, msg, 300),
		(e) => e.category === "auth" && !e.message.includes(g.key),
	);
	fake.mock.mockImplementation(async () => Response.json({ unexpected: true }));
	await assert.rejects(gemini.send(google, msg, 300), (e) => e.correct);
	assert.equal(
		resetMs(
			new Headers({ "retry-after": "3", "x-ratelimit-reset-tokens": "1m2.5s" }),
		),
		62500,
	);
});
test("no dispatch for unapproved, billed, confidential or unsupported targets", async (t) => {
	const fake = t.mock.method(global, "fetch", () => assert.fail());
	assert.throws(() => candidates(g, "gemini", false));
	assert.throws(() => candidates(g, "openrouter", true));
	for (const bad of [
		{ ...g, approved: false },
		{ ...g, freeTier: false },
		{ ...g, model: "paid" },
		{ ...google, publicSource: false },
		{ ...google, geminiEligible: false },
		{ ...google, key: "" },
	]) {
		await assert.rejects(new AnalysisService().run("u", plan, [bad]));
	}
	await assert.rejects(groq.send(google, msg, 90));
	const sensitive = prepare(
		{
			...sample,
			selectedFiles: [{ path: "README.md", content: "Confidential text" }],
		},
		defaults,
	);
	await assert.rejects(
		new AnalysisService().run("u", sensitive, [google]),
		/private/,
	);
	assert.equal(fake.mock.callCount(), 0);
});
test("model then provider failover counts all attempts", async () => {
	const service = new AnalysisService({}, {}, async (c) => {
		if (c.model === small)
			throw new Failure("model", undefined, false, "model");
		if (c.model === large) throw new Failure("quota", 10000, false, "quota");
		return good;
	});
	const r = await service.run("u", plan, [g, alt, google]);
	assert.deepEqual(
		r.analysisMetadata.attempts.map((a) => a.failure),
		["model", "quota", null],
	);
	assert.equal(r.analysisMetadata.provider, "gemini");
	assert.equal(r.analysisMetadata.apiRequests, 3);
	assert.equal(service.router.routes([g, alt], "direct", 500, 500).length, 0);
});
test("global request cap and all providers unavailable", async () => {
	let hits = 0;
	const service = new AnalysisService({}, {}, async () => {
		hits++;
		throw new Failure("bad", undefined, true);
	});
	await assert.rejects(
		service.run("u", { ...plan, limits: { ...defaults, maxRequests: 2 } }, [
			g,
			google,
		]),
	);
	assert.equal(hits, 2);
	await assert.rejects(service.run("u", plan, []));
});
test("circuit expires and evidence-based ranking is stage specific", (t) => {
	const now = t.mock.method(Date, "now", () => 100);
	const r = new Router(100, { batch: { [large]: 1 } });
	assert.equal(r.routes([g, alt], "batch", 100, 10)[0], alt);
	assert.equal(r.routes([g, alt], "direct", 100, 10)[0], g);
	r.block(g, new Failure("quota", 500, false, "quota"));
	now.mock.mockImplementation(() => 400);
	assert.equal(r.routes([g, alt], "batch", 100, 10).length, 0);
	now.mock.mockImplementation(() => 601);
	assert.equal(r.routes([g], "batch", 100, 10).length, 1);
});
test("cancellation and concurrency prevent dispatch", async () => {
	const cancel = new AbortController();
	const service = new AnalysisService({ concurrency: 1 }, {}, async () => {
		cancel.abort();
		return good;
	});
	const first = service.run("u", plan, [g], { signal: cancel.signal });
	await assert.rejects(service.run("u", plan, [g]), /Concurrent/);
	await assert.rejects(first, { name: "AbortError" });
	await assert.rejects(service.run("u", plan, [g], { signal: cancel.signal }), {
		name: "AbortError",
	});
});
test("stable identity, cache isolation and quotas", async () => {
	const reversed = prepare(
		{ ...sample, selectedFiles: [...sample.selectedFiles].reverse() },
		defaults,
	);
	assert.equal(reversed.fingerprint, plan.fingerprint);
	assert.notEqual(
		plan.fingerprint,
		prepare(
			{ ...sample, selectedFiles: [{ path: "a.js", content: "other" }] },
			defaults,
		).fingerprint,
	);
	assert.notEqual(identity("a", plan, [g]), identity("a", plan, [alt]));
	assert.notEqual(identity("a", plan, [g]), identity("b", plan, [g]));
	let calls = 0;
	const service = new AnalysisService(
		{ analyses: 1, presentations: 1, providerRequests: 2 },
		{},
		async () => {
			calls++;
			return good;
		},
	);
	await service.run("a", plan, [g]);
	await service.run("a", plan, [g]);
	assert.equal(calls, 1);
	await service.run("b", plan, [g]);
	assert.equal(calls, 2);
	await assert.rejects(service.run("a", plan, [alt]), /Daily/);
	await assert.rejects(service.run("c", plan, [g]), /quota/);
	service.reserve("a", "presentations");
	assert.throws(() => service.reserve("a", "presentations"));
});
test("hybrid findings repair manifest claims and surface missing UI", async () => {
	const legacy = {
		...structuredClone(blank),
		technologyStack: [
			{
				name: "React",
				description: "declared",
				status: "implemented",
				evidence: [{ path: "package.json", startLine: 1, endLine: 1 }],
			},
		],
	};
	reconcile(legacy, plan.batches.flat(), []);
	assert.equal(legacy.technologyStack[0].status, "installed");
	const r = await new AnalysisService({}, {}, async () => good).run("a", plan, [
		g,
	]);
	assert.equal(
		r.technologyStack.find((t) => t.name.toLowerCase() === "react").status,
		"installed",
	);
	assert.ok(r.features.some((x) => x.name === "Returns JSX markup"));
	assert.ok(r.detectedFacts.some((x) => x.name === "demo-web"));
	assert.ok(
		intelligence.safeParse(require("../../mock-intelligence.json")).success,
	);
});
test("benchmark detection and false metric rejection", () => {
	for (const [name, expected] of Object.entries({
		api: ["GET /items/:sku", "POST /items", "items"],
		web: ["Returns JSX markup", "next"],
		ml: [
			"scikit-learn",
			"Displays a Streamlit title",
			"Calls a model fit method",
		],
		orders: ["TypeScript", "src/index.ts"],
	})) {
		const p = prepare(scan(`../fixtures/benchmark/${name}`), defaults);
		const found = facts(p.batches.flat()).map((f) => f.name);
		for (const fact of expected) assert.ok(found.includes(fact), fact);
	}
	const ref = { path: "a.ts", startLine: 1, endLine: 1 };
	assert.throws(() =>
		validate(
			project,
			JSON.stringify({
				...blank,
				evaluationMetrics: [{ quote: "value70 = 270", evidence: [ref] }],
			}),
			[{ ...ref, content: "value70 = 270" }],
		),
	);
});
test("hierarchical aggregation preserves supported findings omitted from final response", async () => {
	const p = prepare(
		{
			...sample,
			selectedFiles: [
				{ path: "data.ts", content: "export const n = 1;\n".repeat(2000) },
			],
		},
		{ ...defaults, maxBatches: 2 },
	);
	const r = await new AnalysisService({}, {}, async (_, body) => {
		const [first] = JSON.parse(body.messages[1].content);
		if (!first.path) return reply(body);
		return {
			text: JSON.stringify({
				findings: [
					{
						name: "Exports",
						kind: "logic",
						text: "Exports a number",
						ids: [Object.keys(first.blocks)[0]],
					},
				],
			}),
		};
	}).run("u", p, [g]);
	assert.equal(r.technicalImplementation.length, 2);
	assert.equal(r.analysisMetadata.coverage, "partial");
});

test("benchmark checks identity, evidence and reviewer scores", async () => {
	const p = prepare(scan("../fixtures/benchmark/api"), defaults);
	const report = await new AnalysisService({}, {}, async (_, body) =>
		reply(body),
	).run("benchmark", p, [g]);
	const { score } = require("./score.cjs");
	const metrics = score("api", report, {
		supported: 3,
		unsupported: 1,
		covered: 2,
	});
	assert.equal(metrics.accuracy, 0.75);
	assert.equal(metrics.featureCoverage, 2 / 3);
	assert.throws(() => score("web", report), /mismatch/);
});
