const test = require("node:test");
const assert = require("node:assert/strict");
const { scan } = require("../dist/scan");
const { prepare, defaults } = require("../dist/ai/context");
const { AnalysisService } = require("../dist/ai/service");
const { small, large, flash } = require("../dist/ai/policy");
const { ground } = require("../dist/ai/grounding");
const { inventory } = require("../dist/ai/evidence");
const { Failure } = require("../dist/ai/client");
const { Router } = require("../dist/ai/providers");
const g = {
	model: small,
	approved: true,
	key: "test-only-credential",
	freeTier: true,
};
const alt = { ...g, model: large };
const plan = prepare(scan("../fixtures/benchmark/orders"), {
	...defaults,
	maxRequests: 3,
	maxInput: 1000,
	maxOutput: 1800,
	maxTotal: 3000,
	tokenMargin: 55,
});
const check = (path, content, text) =>
	ground(
		text,
		[{ path, startLine: 1, endLine: 1 }],
		[{ path, content, startLine: 1, endLine: 1 }],
	);
const reply = (data) => ({ text: JSON.stringify(data) });
async function orders(limits = {}, bad = "partial", policy = {}) {
	const calls = [];
	const s = new AnalysisService(policy, {}, async (c, b, max) => {
		const data = JSON.parse(b.messages[1].content);
		const first = data[0];
		calls.push([first.path ?? "synthesis", c.model, max]);
		if (!first.blocks)
			return reply({
				overview: {
					text: "Checkout and inventory",
					ids: data.flatMap((item) => item.ids),
				},
				findings: [],
			});
		if (calls.length === 1 && bad === "failed") return { text: "{" };
		if (calls.length === 1 && bad === "transient")
			throw new Failure("transport", 0, false, "network");
		const item = data.at(-1);
		const ids = Object.keys(item.blocks);
		const row = {
			kind: "logic",
			name: "Calculation",
			text: item.path.includes("pricing")
				? "Members get a 10% discount"
				: "Combines quantities by SKU",
			ids,
		};
		const invalid = {
			...row,
			name: "Member pricing",
			text: "Members get a 10% discount with 99% accuracy",
		};
		if (calls.length === 2 && b.response_format.type === "json_object")
			return reply({ findings: [{ ...row, name: invalid.name }] });
		return reply({
			findings:
				calls.length === 1 && bad === "partial" ? [row, invalid] : [row],
		});
	});
	const r = await s.run(
		"offline",
		{ ...plan, limits: { ...plan.limits, ...limits } },
		bad === "transient"
			? [
					g,
					alt,
					{
						...g,
						provider: "gemini",
						model: flash,
						publicSource: true,
						geminiEligible: true,
					},
				]
			: [g, alt],
		{ basicOnFailure: true },
	);
	return { r, calls };
}
test("three slots preserve both orders modules and synthesis after invalid row", async () => {
	const { r, calls } = await orders();
	assert.deepEqual(calls, [
		["src/index.ts", large, 1200],
		["src/services/inventory.ts", large, 1200],
		["synthesis", large, 1800],
	]);
	assert.equal(r.analysisMetadata.mode, "partial");
	assert.equal(r.analysisMetadata.filesAnalyzed, 3);
	assert.equal(r.analysisMetadata.attempts[0].failure, "unverified_metric");
	assert.equal(r.moduleSummaries.length, 2);
	assert.ok(
		r.technicalImplementation.some((c) => c.description.includes("10%")),
	);
	assert.doesNotMatch(JSON.stringify(r), /99%/);
});
test("supported discount permits full orders analysis with exact mandatory budget", async () => {
	const { r } = await orders({ maxTotalOutput: 4200 }, "ok");
	assert.equal(r.analysisMetadata.mode, "ai");
	assert.equal(r.analysisMetadata.coverage, "full");
	assert.equal(r.analysisMetadata.batchesProcessed, 2);
	assert.equal(r.analysisMetadata.apiRequests, 3);
});
for (const bad of ["failed", "transient"])
	test(`unusable module continues without taking inventory slot: ${bad}`, async () => {
		const { r, calls } = await orders({}, bad);
		assert.equal(calls.length, 3);
		assert.equal(r.analysisMetadata.failedBatches, 1);
		assert.equal(r.analysisMetadata.mode, "partial");
		assert.equal(r.analysisMetadata.coverage, "partial");
		assert.equal(r.moduleSummaries.length, 1);
		assert.equal(r.analysisMetadata.retries, 0);
	});
for (const [name, limits, policy] of [
	[
		"input",
		{ maxRequests: 4, maxTotal: plan.estimates.reduce((a, b) => a + b) + 1000 },
		{},
	],
	["completion", { maxRequests: 4, maxTotal: 5000, maxTotalOutput: 4200 }, {}],
	["provider", { maxRequests: 4, maxTotal: 5000 }, { providerRequests: 3 }],
])
	test(`${name} reservation blocks optional correction and model fallback`, async () => {
		const { r, calls } = await orders(limits, "partial", policy);
		assert.equal(calls.length, 3);
		assert.equal(r.moduleSummaries.length, 2);
		assert.equal(r.analysisMetadata.attempts.at(-1).stage, "aggregate");
		assert.equal(r.analysisMetadata.retries, 0);
	});
test("surplus allows one correction while protecting both future stages", async () => {
	const { r, calls } = await orders({
		maxTotal: 5000,
		maxRequests: 4,
		maxTotalOutput: 5400,
	});
	assert.equal(calls.length, 4);
	assert.equal(r.analysisMetadata.mode, "ai");
	assert.equal(r.analysisMetadata.retries, 1);
	assert.equal(r.analysisMetadata.attempts[1].mode, "json_object");
});
test("insufficient completion ceiling returns basic without a send", async () => {
	const p = prepare(scan("../fixtures/heldout/library"), {
		...defaults,
		maxTotalOutput: 50,
	});
	const r = await new AnalysisService({}, {}, async () => assert.fail()).run(
		"local",
		p,
		[g],
		{ basicOnFailure: true },
	);
	assert.equal(r.analysisMetadata.mode, "basic");
	assert.equal(r.analysisMetadata.apiRequests, 0);
	assert.ok(r.apiEndpoints.length);
});
test("20B direct and 120B synthesis only within approved pool", () => {
	const router = new Router();
	assert.equal(router.routes([alt, g], "direct", 500, 500)[0], g);
	assert.equal(router.routes([g, alt], "aggregate", 500, 500)[0], alt);
	assert.deepEqual(router.routes([g], "batch", 500, 500), [g]);
});
test("explicit business values, split ratios and configuration are evidence-bound", () => {
	check(
		"pricing.ts",
		"return member ? total * 0.9 : total",
		"Members receive a 10% discount",
	);
	check("limits.ts", "export const ceiling = 21", "Fixed ceiling of 21 days");
	check(
		"ml.py",
		"train_test_split(x,y,test_size=0.2)",
		"80/20 train/test split",
	);
	check(
		"ml.py",
		"train_test_split(x,y,test_size=0.2)",
		"80% training and 20% test",
	);
	check(
		"ml.py",
		"LogisticRegression(max_iter=300)",
		"Maximum of 300 iterations",
	);
	check("index.ts", "if (days < 1) throw Error()", "Rejects days below 1");
	check("server.js", "res.sendStatus(404)", "HTTP 404");
});
test("wrong ratio, unrelated values and invented measurements stay rejected", () => {
	for (const t of [
		"90/10 split",
		"90% training",
		"20% discount",
		"accuracy 0.2",
		"latency 20 ms",
		"20% faster",
		"Handles 2000 users",
		"Throughput of 20 requests per second",
	])
		assert.throws(
			() => check("ml.py", "train_test_split(x,y,test_size=0.2)", t),
			/unverified_metric/,
		);
	assert.throws(() => check("price.ts", "return total * 0.9", "20% discount"));
	assert.throws(() =>
		check("limits.ts", "const retries=21", "Maximum loan period is 21"),
	);
	assert.throws(() =>
		check("limits.ts", "const ceiling=21", "Ceiling of 22 days"),
	);
});
test("dependency, database, route and runtime inferences need compatible ranges", () => {
	check("requirements.txt", "streamlit", "Streamlit dependency");
	check(
		"api.js",
		'const db=new Database(":memory:")',
		"Initializes an in-memory database",
	);
	check("src.ts", 'router.patch("/loans",handler)', "PATCH /loans");
	for (const [path, source, t] of [
		["app.py", "import streamlit", "Streamlit declared in requirements.txt"],
		["limits.ts", "export const ceiling=21", "Checks integer days"],
		[
			"package.json",
			'{"dependencies":{"sqlite":"1"}}',
			"Initializes SQLite database",
		],
		[
			"schema.sql",
			"CREATE TABLE items(id int)",
			"Database initialization on startup",
		],
		["server.js", 'app.post("/items",fn)', "GET /items"],
		["server.js", "module.exports=app", "GET /items returns JSON"],
		["limits.ts", "const ceiling=21", "Configurable ceiling of 21"],
		["index.ts", "db.query(sql)", "A failure throws and exposes stack traces"],
		[
			"index.ts",
			"reserve(lines)",
			"Missing error handling could leave inconsistent state",
		],
		["index.ts", "if(!x) throw Error()", "Catches exceptions"],
		["index.ts", "app.use(json())", "Enforces authentication"],
		["index.ts", "app.use(json())", "No authorization is required"],
		["index.ts", "db.query(sql)", "Atomic transaction"],
		["index.ts", "if(!x) throw Error()", "Encrypts passwords"],
		["index.ts", "db.query(sql)", "Highly scalable"],
	])
		assert.throws(() => check(path, source, t), undefined, t);
});
test("direct analysis retains supported rows and local facts after bad runtime speculation", async () => {
	const p = prepare(scan("../fixtures/heldout/library"), {
		...defaults,
		maxRequests: 1,
	});
	const ids = [...inventory(p.batches.flat()).keys()];
	const r = await new AnalysisService({}, {}, async () =>
		reply({
			overview: { text: "Loan renewals", ids },
			findings: [
				{ kind: "logic", name: "Cap", text: "Ceiling of 21", ids },
				{
					kind: "security",
					name: "Risk",
					text: "Could expose stack traces",
					ids,
				},
			],
		}),
	).run("local", p, [g]);
	assert.equal(r.analysisMetadata.mode, "partial");
	assert.equal(r.technicalImplementation.length, 1);
	assert.equal(r.securityMechanisms.length, 0);
	assert.equal(r.apiEndpoints[0].name, "PATCH /loans");
});

test("an omitted range cannot produce full AI status", async () => {
	const p = prepare(scan("../fixtures/benchmark/orders"), {
		...defaults,
		maxInput: 850,
		maxRequests: 1,
	});
	const ids = [[...inventory(p.batches.flat()).keys()][0]];
	const r = await new AnalysisService({}, {}, async () =>
		reply({ overview: { text: "Checkout", ids }, findings: [] }),
	).run("local", p, [g]);
	assert.equal(r.analysisMetadata.coverage, "partial");
	assert.equal(r.analysisMetadata.mode, "partial");
});
test("a computation is distinct from a fabricated result", () => {
	check(
		"model.py",
		"model=LogisticRegression(max_iter=300); model.score(X,y)",
		"Runs up to 300 iterations and computes test accuracy",
	);
	assert.throws(() =>
		check("model.py", "model.score(X,y)", "Model accuracy is 97%"),
	);
	assert.throws(() =>
		check("app.ts", "const count=100", "Scales to 100k users"),
	);
});
