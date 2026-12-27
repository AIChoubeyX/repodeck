const { test } = require("node:test");
const assert = require("node:assert/strict");
const { connect, origin, preview } = require("../dist/init");
const root = require("node:path").resolve(__dirname, "../../fixtures/next");
const base = "http://localhost:3000";
const id = "aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa";
test("init keeps only deterministic review metadata and requires a trusted origin", () => {
	for (const url of [
		"http://example.com",
		"https://example.com/path",
		"https://user@example.com",
		"javascript:bad",
	])
		assert.throws(() => origin(url));
	const data = preview(root);
	assert.ok(data.findings.length);
	assert.deepEqual(Object.keys(data).sort(), [
		"coverage",
		"findings",
		"fingerprint",
		"frameworks",
		"languages",
		"metrics",
		"name",
	]);
	for (const f of data.findings)
		assert.deepEqual(Object.keys(f).sort(), ["line", "path", "title"]);
	assert.ok(!JSON.stringify(data).includes(root));
});
for (const state of ["pending", "rejected", "cancel", "approved"])
	test(`device flow ${state}`, async () => {
		const requests = [],
			urls = [];
		let consent = false;
		const run = connect(
			base,
			require("node:path").resolve(root, "../quality/loans"),
			{
				async post(body) {
					requests.push(body);
					if (body.action === "start") return { id };
					if (body.action === "poll")
						return state === "pending" || state === "rejected"
							? { state }
							: { state: "approved", account: "test@example.com" };
					if (body.action === "transfer") {
						assert.ok(consent);
						return { projectId: id };
					}
					return {};
				},
				open: (url) => urls.push(url),
				wait: async () => {},
				confirm: async (account, body) => {
					assert.equal(account, "test@example.com");
					assert.ok(body.findings.length);
					consent = state === "approved";
					return consent;
				},
			},
		);
		if (state === "approved") await run;
		else
			await assert.rejects(
				run,
				state === "pending"
					? /timed out/
					: state === "rejected"
						? /rejected/
						: /Cancelled/,
			);
		assert.equal(
			requests.filter((b) => b.action === "transfer").length,
			Number(consent),
		);
		assert.equal(requests.at(-1).action, consent ? "transfer" : "cancel");
		assert.equal(
			requests.filter((b) => b.action === "poll").length,
			state === "pending" ? 108 : 1,
		);
		for (const b of requests)
			if (b.action !== "transfer") assert.ok(!("payload" in b));
		for (const url of urls) assert.ok(!url.includes(requests[0].secret));
		assert.equal(urls.length, consent ? 2 : 1);
	});
