#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { Command, InvalidArgumentError } from "commander";
import { run } from "./ai/command";
import { defaults as ai, Problem } from "./ai/context";
import { init, preview } from "./init";
import { defaults, scan } from "./scan";

function positive(value: string) {
	const n = Number(value);
	if (!Number.isSafeInteger(n) || n < 1)
		throw new InvalidArgumentError("Use a positive integer.");
	return n;
}
const cli = new Command()
	.name("repodeck")
	.version("0.1.0")
	.description("Scan offline or analyze approved context with Groq");
cli
	.command("scan")
	.description("Summarize a project locally")
	.option("-p, --path <directory>", "project directory", ".")
	.option("-o, --output <file>", "create a new JSON report")
	.option("--max-files <count>", "selected files", positive, defaults.maxFiles)
	.option(
		"--max-file-bytes <bytes>",
		"individual file limit",
		positive,
		defaults.maxFileBytes,
	)
	.option(
		"--max-bytes <bytes>",
		"selected content budget",
		positive,
		defaults.maxBytes,
	)
	.action(({ path, output, ...limits }) => {
		console.error("Scanning local files...");
		try {
			const report = scan(path, limits);
			const s = report.statistics;
			console.log(`Files discovered ${s.totalFilesDiscovered} | selected ${s.includedFiles} | excluded ${s.excludedFiles}
Selected bytes ${s.totalSelectedBytes} | skipped directories ${s.skippedDirectories} | skipped links ${s.skippedLinks}
Languages  ${report.languages.join(", ") || "Unknown"}
Frameworks and runtimes  ${report.frameworks.join(", ") || "Unknown"}`);
			for (const warning of report.warnings)
				console.error("Warning —", warning);
			if (output) {
				try {
					writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`, {
						flag: "wx",
						mode: 0o600,
					});
					console.log("JSON report saved locally.");
				} catch {
					console.error(
						"Cannot create report. Choose a new filename in a writable directory.",
					);
					process.exitCode = 1;
				}
			}
		} catch {
			console.error(
				"Scan failed. Check that --path is a readable directory without a root symlink and .gitignore is readable.",
			);
			process.exitCode = 1;
		}
	});
cli
	.command("analyze")
	.description("Review and approve free AI destinations")
	.option("-p, --path <directory>", "project directory")
	.option("--basic", "Local deterministic intelligence only")
	.option(
		"--providers <list>",
		"Ordered choices: groq,groq-alt,qwen,gemini",
		"groq",
	)
	.option("--public-source", "Public and free of personal or sensitive data")
	.option("--report <file>", "Phase 1 JSON report")
	.option("-o, --output <file>", "new intelligence JSON file")
	.option("--dry-run", "plan locally without requests")
	.option("--inspect", "print prepared source messages locally")
	.option(
		"--token-margin <percent>",
		"input safety margin (%)",
		positive,
		ai.tokenMargin,
	)
	.option("--max-input <tokens>", "per request input", positive, ai.maxInput)
	.option(
		"--max-total-output <tokens>",
		"combined completion ceilings",
		positive,
	)
	.option("--max-output <tokens>", "per request output", positive, ai.maxOutput)
	.option("--max-batches <count>", "source batch cap", positive, ai.maxBatches)
	.option("--max-requests <count>", "all attempts", positive, ai.maxRequests)
	.option(
		"--max-total <tokens>",
		"cumulative estimated input",
		positive,
		ai.maxTotal,
	)
	.action(async (options) => {
		try {
			await run(options);
		} catch (error) {
			console.error(
				error instanceof Problem
					? error.message
					: "Analysis failed. Check configuration, input and permissions.",
			);
			process.exitCode = 1;
		}
	});
cli
	.command("init")
	.description("Connect a repository after browser approval and local review")
	.option("-p, --path <directory>", "repository folder", ".")
	.option(
		"--server <origin>",
		"trusted RepoDeck website",
		"http://localhost:3000",
	)
	.option("--audit <file>", "write local diagnostics only and exit")
	.action(async ({ path, server, audit }) => {
		try {
			if (audit) {
				preview(path, audit);
				console.log("Local audit created. No network requests.");
				return;
			}
			await init(path, server);
		} catch (error) {
			console.error(
				error instanceof Problem
					? error.message
					: "Connection failed. Check the server and readable repository files.",
			);
			process.exitCode = 1;
		}
	});
void cli.parseAsync();
