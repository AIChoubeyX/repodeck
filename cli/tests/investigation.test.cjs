const { test } = require("node:test");
const assert = require("node:assert/strict");
const { repositoryMap, investigate } = require("../dist/investigation");
const {
	packet,
	relationalKnowledge,
	knowledgeSchema,
} = require("../dist/knowledge");
const { connect } = require("../dist/init");
const path = require("node:path");
test("documentation ranks an implementation and bounded reads follow only indexed imports", () => {
	const m = repositoryMap();
	const add = (path, content, category = "Service") =>
		m.index({ path, category, module: "warehouse" }, content);
	add("README.md", "Warehouse dispatch shipments", "Documentation");
	add("dispatch.ts", "export function dispatchShipments() {}");
	add("x.ts", "export function utility() {}");
	add("router.ts", "router.post('/dispatch',dispatchShipments)");
	add("db.sql", "CREATE TABLE parcels (id int)");
	m.link("router.ts", "dispatch.ts");
	assert.ok(m.boost("dispatch.ts") > m.boost("x.ts"));
	for (const q of [
		{ op: "read_symbol", query: "dispatchShipments" },
		{ op: "inspect_routes" },
		{ op: "inspect_schema" },
		{ op: "inspect_module", query: "warehouse" },
		{ op: "search_code", query: "dispatch" },
		{ op: "follow_imports", path: "router.ts" },
	])
		assert.ok(m.query(q).length);
	const read = { op: "read_file", path: "x.ts", start: 1, lines: 1 };
	assert.throws(() => m.query({ ...read, path: "../.env" }));
	assert.throws(() => m.query({ ...read, lines: 13 }));
	for (let i = 0; i < 64; i++) m.query(read);
	assert.deepEqual(m.query(read), []);
});
test("relational scheduling needs linked writes, timing and a foreign key", () => {
	const m = repositoryMap();
	m.index(
		{ path: "store.ts", category: "Service", module: "shipping" },
		[
			"INSERT INTO shipments",
			"for(const item of parcels) {",
			"new Date(start + index * interval)",
			"INSERT INTO labels",
			"printQueue.add(",
			"delay: offset",
		].join("\n"),
	);
	m.index(
		{ path: "data.sql", category: "Schema", module: "shipping" },
		"CREATE TABLE labels (\nshipment_id REFERENCES shipments(id)",
	);
	const p = packet.parse(investigate(m, new Map(), 2));
	const k = relationalKnowledge("demo", p);
	assert.match(k.purpose.text, /label per parcel/);
	assert.ok(k.relationships.some((r) => r.to === "Job queue"));
	assert.equal(
		knowledgeSchema.safeParse({ ...k, evidence: [] }).success,
		false,
	);
	assert.equal(
		relationalKnowledge("demo", {
			...p,
			facts: p.facts.filter((f) => f.kind !== "reference"),
		}),
		null,
	);
	assert.ok(
		!relationalKnowledge("demo", {
			...p,
			facts: p.facts.filter((f) => f.kind !== "delay"),
		}).modules.some((m) => m.type === "queue"),
	);
});
test("rejected exercises never start a device session", async () => {
	let calls = 0;
	await assert.rejects(
		connect(
			"http://localhost:3000",
			path.resolve(__dirname, "../../fixtures/quality/exercises"),
			{
				post: async () => {
					calls++;
				},
			},
		),
		/exercises/,
	);
	assert.equal(calls, 0);
});
