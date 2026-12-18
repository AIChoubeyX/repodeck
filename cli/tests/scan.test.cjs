const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { join, resolve } = require("node:path");
const { tmpdir } = require("node:os");
const { spawnSync } = require("node:child_process");
const { scan } = require("../dist/scan");
const { reportSchema } = require("../dist/report");
const fixture = (name) => resolve(__dirname, "../../fixtures", name);
function temp(t, files = {}) {
	const root = fs.mkdtempSync(join(tmpdir(), "repodeck-"));
	t.after(() => fs.rmSync(root, { recursive: true, force: true }));
	for (const [name, data] of Object.entries(files))
		fs.writeFileSync(join(root, name), data);
	return root;
}
for (const [name, language, frameworks] of [
	["next", "TypeScript", ["Next.js", "Node.js", "React"]],
	["backend", "JavaScript", ["Express", "Node.js"]],
	["python", "Python", ["Streamlit"]],
]) {
	test(name, () => {
		const report = scan(fixture(name));
		assert.deepEqual(report.frameworks, frameworks);
		assert.deepEqual(report.languages, [language]);
		assert.equal(report.entryPoints.length, 1);
		assert.ok(report.dependencies.length);
		assert.deepEqual(reportSchema.parse(report), report);
		assert.equal(
			reportSchema.safeParse({ ...report, schemaVersion: 2 }).success,
			false,
		);
	});
}
test("nested ignores, negation and secret omission", (t) => {
	const root = temp(t);
	fs.cpSync(fixture("privacy"), root, { recursive: true });
	for (const file of [
		"ignored.js",
		"src/local.js",
		".env.test",
		"credentials.json",
		"private.key",
		"src/a.tmp.js",
	])
		fs.writeFileSync(join(root, file), "forbidden");
	const r = scan(root);
	assert.equal(r.statistics.excludedByReason.ignored, 3);
	assert.equal(r.statistics.excludedByReason.sensitive, 3);
	assert.ok(r.statistics.skippedDirectories);
	assert.ok(r.selectedFiles.some((f) => f.path === "src/safe.tmp.js"));
	assert.doesNotMatch(JSON.stringify(r), /forbidden|synthetic-only/);
	assert.ok(r.warnings.length);
});
test("priority and budgets", (t) => {
	const root = temp(t, { "README.md": "12345", "a.js": "ab", "app.js": "abc" });
	assert.equal(scan(root, { maxFiles: 1 }).selectedFiles[0].path, "README.md");
	assert.equal(scan(root, { maxFiles: 1 }).statistics.includedFiles, 1);
	assert.equal(scan(root, { maxBytes: 7 }).statistics.totalSelectedBytes, 7);
	assert.equal(
		scan(root, { maxFileBytes: 3 }).statistics.totalSelectedBytes,
		5,
	);
});
test("empty and missing directories", (t) => {
	const root = temp(t);
	assert.equal(scan(root).statistics.includedFiles, 0);
	assert.throws(() => scan(join(root, "missing")));
});
test("external directory link", (t) => {
	const root = temp(t);
	const link = join(root, "linked");
	fs.symlinkSync(temp(t, { "file.js": "outside" }), link, "junction");
	assert.equal(scan(root).statistics.skippedLinks, 1);
	assert.throws(() => scan(link));
	assert.equal(scan(root).selectedFiles.length, 0);
});
test("languages, imports and binary filtering", (t) => {
	const root = temp(t, {
		"main.cpp": "int main(){}",
		"foo.c": "int x;",
		"App.java": "class App {}",
		"bad.js": "\0binary",
		"main.py": "import flask\nfrom fastapi import FastAPI\nimport django",
	});
	const r = scan(root);
	assert.deepEqual(r.languages, ["C", "C++", "Java", "Python"]);
	assert.deepEqual(r.frameworks, ["Django", "FastAPI", "Flask"]);
	assert.equal(r.statistics.excludedByReason.binary, 1);
});
test("local CLI only saves explicitly and avoids overwrites and rescans", (t) => {
	const cwd = temp(t, { "app.js": "throw Error('should never run')" });
	const run = (...args) =>
		spawnSync(
			process.execPath,
			[resolve(__dirname, "../dist/index.js"), "scan", ...args],
			{ cwd, encoding: "utf8" },
		);
	assert.equal(run().status, 0);
	assert.deepEqual(fs.readdirSync(cwd), ["app.js"]);
	assert.equal(run("--output", "snapshot.json").status, 0);
	assert.equal(run("--output", "snapshot.json").status, 1);
	assert.equal(scan(cwd).statistics.excludedByReason.report, 1);
	assert.equal(run("--max-files", "-1").status, 1);
});
