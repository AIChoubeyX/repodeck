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
const config = {
	model: "openai/gpt-oss-20b",
	key: "mock-credential-only",
	freeTier: true,
	approved: true,
};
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
const { inventory } = require("../dist/ai/evidence");
function compact(chunks = plan.batches.flat()) {
	return {
		overview: { text: "Demo", ids: [[...inventory(chunks).keys()][0]] },
		findings: [],
	};
}
const success = async () => ({
	text: JSON.stringify(compact()),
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
			choices: [{ message: { content: JSON.stringify(compact()) } }],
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
	const [pageId, page] = [...inventory(large.batches[0])].find(
		([, v]) => v.ref.path === ref.path,
	);
	const report = await analyze(
		large,
		config,
		async (_, body) => {
			calls++;
			if (calls === 1)
				return {
					text: JSON.stringify({
						findings: [
							{ kind: "feature", name: "Greeting", text: "UI", ids: [pageId] },
						],
					}),
				};
			if (calls <= 5) throw new Failure("invalid summary", undefined, true);
			const [first] = JSON.parse(body.messages[1].content);
			assert.ok(first.ids.length);
			return {
				text: JSON.stringify({
					overview: { text: "Demo", ids: first.ids },
					findings: [],
				}),
			};
		},
		noop,
	);
	assert.equal(report.analysisMetadata.failedBatches, 2);
	assert.equal(report.analysisMetadata.coverage, "partial");
	assert.equal(report.analysisMetadata.apiRequests, 6);
	assert.deepEqual(report.moduleSummaries[0].findings[0].evidence, [page.ref]);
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

test("Groq nullable strings avoid ambiguous anyOf while local validation remains strict", () => {
	const format = request("direct", []).response_format;
	assert.equal(format.json_schema.strict, true);
	const fields = format.json_schema.schema.properties;
	assert.deepEqual(Object.keys(fields), ["overview", "findings"]);
	assert.doesNotMatch(JSON.stringify(fields), /anyOf|presentationOutline/);
	assert.equal(
		project.safeParse({ ...result, projectName: "" }).success,
		false,
	);
	assert.equal(
		project.safeParse({
			...result,
			presentationOutline: result.presentationOutline.slice(0, 5),
		}).success,
		false,
	);
});
test("permanent Groq schema rejection exposes safe diagnostics without retry", async (t) => {
	const error = {
		type: "invalid_request_error",
		message:
			"invalid JSON schema for response_format: 'analysis': /properties/projectName/anyOf: anyOf branches must be disambiguated Authorization: Bearer " +
			config.key +
			" private-source",
		failed_generation: "private-source",
	};
	const fake = t.mock.method(global, "fetch", async () =>
		Response.json(
			{ error },
			{ status: 400, headers: { "x-request-id": "req_fixture" } },
		),
	);
	await assert.rejects(analyze(plan, config, send, noop), (e) => {
		assert.match(
			e.message,
			/HTTP 400.*code=unavailable.*invalid_request_error.*req_fixture.*projectName.*anyOf/,
		);
		assert.doesNotMatch(
			e.message,
			/Authorization|mock-credential|private-source/,
		);
		return true;
	});
	assert.equal(fake.mock.callCount(), 1);
});
test("generated slide count failure can be corrected once", async (t) => {
	let calls = 0;
	t.mock.method(global, "fetch", async () =>
		++calls === 1
			? Response.json(
					{
						error: {
							code: "json_validate_failed",
							message: "/presentationOutline/minItems: minItems: got 5, want 8",
						},
					},
					{ status: 400 },
				)
			: Response.json({
					choices: [{ message: { content: JSON.stringify(compact()) } }],
				}),
	);
	const report = await analyze(plan, config, send, noop);
	assert.equal(report.analysisMetadata.retries, 1);
});
test("Groq errors distinguish model, parameters, truncation and server failures", async (t) => {
	const fake = t.mock.method(global, "fetch");
	for (const [status, code, message, pattern] of [
		[404, "model_not_found", "", /Model unavailable/],
		[
			400,
			"invalid_parameter",
			"bad reasoning_effort",
			/parameter.*reasoning_effort/,
		],
		[
			400,
			"json_validate_failed",
			"max completion tokens reached before generating a valid document",
			/max-output/,
		],
		[503, "server_error", "", /server error/],
	]) {
		fake.mock.mockImplementation(async () =>
			Response.json({ error: { code, message } }, { status }),
		);
		await assert.rejects(
			send(config, request("direct", []), 3200),
			(e) =>
				pattern.test(e.message) &&
				!e.correct &&
				(status === 503 ? e.delay === 0 : e.delay === undefined),
		);
	}
});

const sparse = {
	...result,
	projectName: null,
	presentationOutline: undefined,
	overview: {
		description: null,
		problemStatement: null,
		objectives: [],
		applicationType: null,
		intendedUsers: [],
		evidence: [],
	},
	technologyStack: [],
	features: [],
	architecture: { description: null, components: [], connections: [] },
	limitations: ["No demonstrated behavior."],
};
test("sparse project requires no outline or invented architecture", async () => {
	const output = await analyze(
		prepare(
			{
				...sample,
				selectedFiles: [{ path: "README.md", content: "# Sample" }],
			},
			defaults,
		),
		config,
		async () => ({
			text: JSON.stringify(
				compact([
					{ path: "README.md", content: "# Sample", startLine: 1, endLine: 1 },
				]),
			),
		}),
	);
	assert.equal("presentationOutline" in output, false);
	assert.deepEqual(output.architecture, sparse.architecture);
	assert.deepEqual(output.features, []);
	for (const fallback of [false, true])
		assert.doesNotMatch(
			JSON.stringify(request("direct", [], fallback)),
			/slide|presentationOutline/i,
		);
	assert.equal(
		intelligence.parse(require("../../mock-intelligence.json"))
			.presentationOutline.length,
		8,
	);
});
test("strict generation error falls back once with identical evidence and local validation", async (t) => {
	const bodies = [];
	t.mock.method(global, "fetch", async (_, init) => {
		bodies.push(JSON.parse(init.body));
		if (bodies.length === 1)
			return Response.json(
				{ error: { code: "output_parse_failed" } },
				{ status: 400 },
			);
		return Response.json({
			choices: [{ message: { content: JSON.stringify(compact()) } }],
		});
	});
	const out = await analyze(plan, config, send, noop);
	assert.deepEqual(out.analysisMetadata.responseModes, [
		"json_schema",
		"json_object",
	]);
	assert.deepEqual(bodies[1].response_format, { type: "json_object" });
	assert.deepEqual(bodies[0].messages[1], bodies[1].messages[1]);
	assert.match(bodies[1].messages[0].content, /JSON Schema/);
});
test("invalid fallback evidence fails closed without another attempt", async () => {
	let calls = 0;
	await assert.rejects(
		analyze(plan, config, async () => {
			if (++calls === 1)
				throw new Failure("schema generation failed", undefined, true);
			return {
				text: JSON.stringify({
					...sparse,
					features: [{ ...feature, evidence: [{ ...ref, endLine: 999 }] }],
				}),
			};
		}),
		/unsupported evidence/,
	);
	assert.equal(calls, 2);
});
test("margin applies to framing, schema and messages and reserves completion space", () => {
	const body = request("direct", plan.batches[0]);
	assert.equal(cost(body), Math.ceil(cost(body, 0) * 1.3));
	assert.equal(
		prepare(sample, { ...defaults, tokenMargin: 50 }).estimates[0],
		cost(body, 50),
	);
	assert.throws(
		() => prepare(sample, { ...defaults, maxInput: 130000 }),
		/window/,
	);
});
test("actual input overruns prevent an otherwise affordable fallback", async () => {
	const maxTotal =
		plan.estimates[0] + cost(request("direct", plan.batches[0], true));
	let calls = 0;
	await assert.rejects(
		analyze(
			{ ...plan, limits: { ...defaults, maxTotal } },
			config,
			async () => {
				calls++;
				return {
					text: "{}",
					usage: { prompt_tokens: plan.estimates[0] + 1, completion_tokens: 5 },
				};
			},
		),
		/Invalid JSON/,
	);
	assert.equal(calls, 1);
});
test("usage ledger retains estimates on unmetered failures and charges measured overruns", async () => {
	let calls = 0;
	const r = await analyze(
		plan,
		config,
		async () => {
			if (++calls === 1) throw new Failure("temporary", 0);
			return {
				...(await success()),
				usage: {
					prompt_tokens: plan.estimates[0] + 100,
					completion_tokens: 12,
				},
			};
		},
		noop,
	);
	assert.equal(
		r.analysisMetadata.budgetedInputTokens,
		2 * plan.estimates[0] + 100,
	);
	assert.equal(r.analysisMetadata.inputTokens, plan.estimates[0] + 100);
});

test("source constants and isolated numbers are not evaluation results", () => {
	const chunk = { ...ref, content: "export const value70 = 270" };
	for (const quote of ["270", chunk.content]) {
		const response = JSON.stringify({
			...sparse,
			evaluationMetrics: [{ quote, evidence: [ref] }],
		});
		assert.throws(
			() => validate(project, response, [chunk]),
			/Unsupported metric/,
		);
	}
	const quote = "Test accuracy: 95%";
	const valid = JSON.stringify({
		...sparse,
		evaluationMetrics: [{ quote, evidence: [ref] }],
	});
	assert.equal(
		validate(project, valid, [{ ...ref, content: quote }]).evaluationMetrics
			.length,
		1,
	);
});
