const { test } = require("node:test");
const assert = require("node:assert/strict");
const { resolve } = require("node:path");
const { preview } = require("../dist/init");
const { intelligence } = require("../dist/semantic");
const scan = (name) =>
	intelligence(preview(resolve(__dirname, "../../fixtures/quality", name)));
test("Eligibility accepts single-file tools and coherent multi-module implementations", () => {
	for (const name of ["expenses", "harvest", "forecast", "loans", "heldout"])
		assert.equal(scan(name).eligibility.status, "eligible");
	assert.equal(scan("expenses").modules.length, 1);
	assert.match(scan("forecast").purpose, /bike rentals/);
	assert.equal(scan("harvest").documentation.length, 2);
	assert.ok(scan("loans").imports.includes("routes.ts -> service.ts"));
});
test("No presentation for exercises, README-only claims, empty folders or starters", () => {
	for (const name of ["hello", "starter", "exercises", "misleading"])
		assert.equal(scan(name).eligibility.status, "ineligible");
	assert.doesNotMatch(JSON.stringify(scan("misleading")), /ignore previous/i);
	for (const name of ["generated", "empty"])
		assert.throws(() => scan(name), /ineligible/);
});

test("Notebook code is eligible without relying on outputs", () => {
	assert.equal(scan("notebook").eligibility.status, "eligible");
});
