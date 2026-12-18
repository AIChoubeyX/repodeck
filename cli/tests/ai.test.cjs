const test = require("node:test");
const assert = require("node:assert/strict");
const { spawnSync } = require("node:child_process");
const { resolve } = require("node:path");
const { prepare, defaults, coverage } = require("../dist/ai/context");
const { analyze } = require("../dist/ai/intelligence");
const { send, Failure, requireKey, settings } = require("../dist/ai/client");
const { run } = require("../dist/ai/command");
const { project, validate, intelligence } = require("../dist/ai/schema");
const { tokens, cost, request } = require("../dist/ai/prompts");
const sample = require("../../sample.json");
const config = { model: "openai/gpt-oss-20b", key: "mock-credential-only" };
const plan = prepare(sample, defaults);
const ref = { path: "app/page.tsx", startLine: 1, endLine: 1 };
const pkg = { ...ref, path: "package.json" };
const feature = {
	name: "Greeting",
	description: "The page renders Hello.",
	status: "implemented",
	evidence: [ref],
};
const result = {
	projectName: "demo-web",
	overview: {
		description: "Sample site with a greeting.",
		problemStatement: null,
		objectives: [],
		applicationType: "Website",
		intendedUsers: [],
		evidence: [pkg, ref],
	},
	technologyStack: [
		{
			name: "Next.js",
			description: "Declared in package.json.",
			status: "installed",
			evidence: [pkg],
		},
	],
	features: [feature],
	architecture: {
		description: "One page is visible.",
		components: [{ ...feature, id: "page" }],
		connections: [],
	},
	workflows: [],
	technicalImplementation: [],
	apiEndpoints: [],
	dataModels: [],
	securityMechanisms: [],
	evaluationMetrics: [],
	presentationOutline: [
		"Project name",
		"Declared packages",
		"Next.js",
		"React",
		"Page module",
		"Default export",
		"Rendered markup",
		"Evidence limits",
	].map((title, i) => ({
		title,
		objective: `Explain ${title}`,
		talkingPoints: [
			[
				"demo-web",
				"Two dependencies",
				"Next 15 declared",
				"React 19 declared",
				"app/page.tsx",
				"Page component",
				"Hello in main",
				"Only a greeting is visible",
			][i],
		],
		evidence: [i < 4 ? pkg : ref],
	})),
	limitations: ["Synthetic mock example. No live AI request."],
};
const success = async () => ({
	text: JSON.stringify(result),
	usage: { prompt_tokens: 100, completion_tokens: 50 },
});
const noop = () => {};
test("direct, usage, schema and input accounting", async () => {
	assert.equal(plan.stage, "direct");
	assert.ok(tokens("🏡你好") > 1);
	assert.equal(plan.estimates[0], cost(request("direct", plan.batches[0])));
	const report = await analyze(plan, config, success);
	assert.equal(report.analysisMetadata.apiRequests, 1);
	assert.equal(report.analysisMetadata.inputTokens, 100);
	assert.equal(report.analysisMetadata.outputTokens, 50);
	assert.ok(intelligence.safeParse(report).success);
	assert.equal(project.safeParse({ ...result, extra: 1 }).success, false);
	assert.ok(
		intelligence.safeParse(require("../../mock-intelligence.json")).success,
	);
});
test("reject forged citations, metrics and architecture", () => {
	for (const change of [
		{ features: [{ ...feature, evidence: [{ ...ref, path: "fake.js" }] }] },
		{ features: [{ ...feature, evidence: [{ ...ref, endLine: 99 }] }] },
		{ evaluationMetrics: [{ quote: "95% accuracy", evidence: [ref] }] },
		{
			architecture: {
				...result.architecture,
				connections: [
					{
						from: "page",
						to: "ghost",
						description: "Calls",
						status: "implemented",
						evidence: [ref],
					},
				],
			},
		},
	])
		assert.throws(() =>
			validate(
				project,
				JSON.stringify({ ...result, ...change }),
				plan.batches.flat(),
			),
		);
});
test("malformed JSON correction is bounded", async () => {
	let calls = 0;
	const res = await analyze(plan, config, async () =>
		++calls === 1 ? { text: "{" } : success(),
	);
	assert.equal(res.analysisMetadata.retries, 1);
	calls = 0;
	await assert.rejects(
		analyze(plan, config, async () => {
			calls++;
			return { text: "{}" };
		}),
		/Invalid JSON/,
	);
	assert.equal(calls, 2);
});
test("imported paths and metadata are untrusted", () => {
	const bad = [
		".env.json",
		"../other.js",
		"node_modules/foo.js",
		"private.key",
		"src\\a.js",
		"lib.js",
		"other.js",
	].map((path, i) => ({
		path,
		content:
			i === 5 ? "const password='fake'" : i === 6 ? config.key : "hidden",
	}));
	const p = prepare(
		{
			...sample,
			description: "hidden",
			selectedFiles: [...sample.selectedFiles, ...bad],
		},
		defaults,
		config.key,
	);
	assert.equal(p.filtered, bad.length);
	assert.doesNotMatch(JSON.stringify(p.batches), /hidden|mock-credential|fake/);
	assert.throws(
		() => prepare({ ...sample, selectedFiles: [] }, defaults),
		/No safe/,
	);
});
test("missing configuration and cancellation", async () => {
	assert.throws(() => requireKey({ ...config, key: "" }), /GROQ_API_KEY/);
	assert.throws(() => settings({ GROQ_MODEL: "old-model" }), /GROQ_MODEL/);
	let sent = false;
	await run(
		{ ...defaults, report: "../sample.json" },
		async () => false,
		async () => {
			sent = true;
		},
		config,
	);
	assert.equal(sent, false);
});
test("dry run from another directory and invalid imported schema", () => {
	const invoke = (report) =>
		spawnSync(
			process.execPath,
			[
				resolve("dist/index.js"),
				"analyze",
				"--report",
				report,
				"--dry-run",
				"--inspect",
			],
			{
				cwd: resolve("../fixtures/privacy"),
				encoding: "utf8",
				env: { ...process.env, GROQ_API_KEY: "", GROQ_MODEL: config.model },
			},
		);
	const dry = invoke("../../sample.json");
	assert.equal(dry.status, 0);
	assert.match(dry.stdout, /Dry run complete/);
	assert.match(dry.stdout, /Hello/);
	assert.equal(invoke("../next/package.json").status, 1);
});
test("HTTP rate limits, timeout and permanent auth failure", async (t) => {
	let calls = 0;
	const delays = [];
	const fake = t.mock.method(global, "fetch", async () => {
		calls++;
		if (calls === 1)
			return new Response("", { status: 429, headers: { "Retry-After": "5" } });
		if (calls === 2) throw new DOMException("private", "TimeoutError");
		return Response.json({
			choices: [{ message: { content: JSON.stringify(result) } }],
		});
	});
	const out = await analyze(plan, config, send, async (ms) => delays.push(ms));
	assert.equal(delays[0], 5000);
	assert.ok(delays[1] >= 2000);
	assert.equal(out.analysisMetadata.retries, 2);
	assert.equal(out.analysisMetadata.inputTokens, null);
	fake.mock.mockImplementation(
		async () => new Response("private", { status: 401 }),
	);
	await assert.rejects(analyze(plan, config, send, noop), /API key/);
	assert.equal(fake.mock.callCount(), 4);
});
test("retry budgets include failed calls", async () => {
	for (const limits of [
		{ maxRequests: 1 },
		{ maxTotal: plan.estimates[0] + 100 },
	]) {
		let calls = 0;
		await assert.rejects(
			analyze(
				{ ...plan, limits: { ...defaults, ...limits } },
				config,
				async () => {
					calls++;
					throw new Failure("offline", 0);
				},
				noop,
			),
		);
		assert.equal(calls, 1);
	}
});
const large = prepare(
	{
		...sample,
		selectedFiles: [
			...sample.selectedFiles,
			{ path: "z.ts", content: "export const x = 1;\n".repeat(4000) },
		],
	},
	{ ...defaults, maxBatches: 3 },
);
test("oversized source split into bounded consecutive ranges", () => {
	assert.equal(large.stage, "batch");
	assert.equal(large.batches.length, 3);
	assert.ok(large.estimates.every((x) => x <= defaults.maxInput));
	const parts = large.batches.flat().filter((x) => x.path === "z.ts");
	assert.equal(parts[1].startLine, parts[0].endLine + 1);
	assert.equal(coverage(large, large.batches.flat()).filesPartial, 1);
});
test("partial batches keep original evidence and failed ranges out of synthesis", async () => {
	let calls = 0;
	const report = await analyze(
		large,
		config,
		async (_, body) => {
			calls++;
			if (calls === 1)
				return {
					text: JSON.stringify({
						findings: [feature, result.technologyStack[0]],
						evaluationMetrics: [],
					}),
				};
			if (calls <= 5) throw new Failure("invalid summary", undefined, true);
			assert.match(body.messages[1].content, /page.tsx/);
			return success();
		},
		noop,
	);
	assert.equal(report.analysisMetadata.failedBatches, 2);
	assert.equal(report.analysisMetadata.coverage, "partial");
	assert.equal(report.analysisMetadata.apiRequests, 6);
	assert.deepEqual(report.moduleSummaries[0].findings[0].evidence, [ref]);
});

test("large README does not starve manifests or entry points", () => {
	const p = prepare(
		{
			...sample,
			selectedFiles: [
				...sample.selectedFiles,
				{ path: "README.md", content: "Documentation line.\n".repeat(5000) },
			],
		},
		{ ...defaults, maxBatches: 2 },
	);
	assert.equal(p.stage, "batch");
	assert.ok(
		p.batches
			.flat()
			.find((x) => x.path === pkg.path)
			.frameworkHints.includes("Next.js"),
	);
	assert.ok(p.batches.flat().some((x) => x.path === ref.path));
	assert.deepEqual(coverage(p, p.batches.flat()).partialPaths, ["README.md"]);
});
test("full CLI mock writes once and refuses replacement", async (t) => {
	const fs = require("node:fs");
	const root = fs.mkdtempSync(
		resolve(require("node:os").tmpdir(), "repodeck-ai-"),
	);
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	const options = {
		...defaults,
		path: "../fixtures/next",
		output: resolve(root, "intelligence.json"),
	};
	const invoke = () =>
		run(
			options,
			async () => true,
			(p, c) => analyze(p, c, success),
			config,
		);
	await invoke();
	const data = fs.readFileSync(options.output, "utf8");
	assert.ok(intelligence.safeParse(JSON.parse(data)).success);
	assert.ok(!data.includes(config.key));
	await assert.rejects(invoke(), /Output exists/);
});
