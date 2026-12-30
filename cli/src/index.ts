#!/usr/bin/env node
import { writeFileSync } from "node:fs";
import { Command, InvalidArgumentError } from "commander";
import { run } from "./ai/command";
import { defaults as ai, Problem } from "./ai/context";
import { HybridIndex } from "./hybrid";
import { init, preview } from "./init";
import { references } from "./references/commands";
import { RepositoryIndex } from "./retrieval";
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
				console.error("Warning ÃƒÆ’Ã‚Â¢ÃƒÂ¢Ã¢â‚¬Å¡Ã‚Â¬ÃƒÂ¢Ã¢â€šÂ¬Ã‚Â", warning);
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

import { EvidenceGraph } from "./graph";
import { investigateOffline } from "./offline";
import { assess, Registry } from "./tools";

for (const action of ["index", "search", "graph", "investigate"]) {
	const cmd = cli
		.command(action)
		.description("Inspect local repository evidence offline")
		.option("-p, --path <directory>", "repository", ".")
		.option("--chunks", "include local source chunks")
		.option("--top <count>", "maximum results", positive, 10)
		.option(
			"--budget <tokens>",
			"estimated source token limit",
			positive,
			4000,
		);
	if (action === "investigate")
		cmd
			.option("--offline", "local deterministic planning")
			.option("--query <question>", "targeted investigation");
	if (action === "search")
		cmd
			.argument("<text>")
			.option("--expand-graph", "include related implementations")
			.option("--mode <mode>", "sparse, dense or hybrid", "sparse")
			.option("--candidates <count>", "per ranking", positive, 40)
			.option("--smoothing <k>", "RRF constant", positive, 60);
	cmd.action(async (text: unknown) => {
		try {
			const opts = cmd.opts(),
				index = new RepositoryIndex(opts.path),
				report = index.refresh();
			let result: unknown;
			if (action === "index")
				result = {
					...report,
					chunksDetail: opts.chunks ? index.chunks() : undefined,
				};
			else if (action === "search") {
				const engine = new HybridIndex(index);
				const q = {
					mode: opts.mode,
					candidates: opts.candidates,
					smoothing: opts.smoothing,
					text: String(text),
					scope: index.scope,
					topK: opts.top,
					budget: opts.budget,
				};
				const hits = opts.expandGraph
					? await new EvidenceGraph(index).search(engine, q)
					: await engine.search(q);
				result = {
					partial: report.partial,
					indexMs: report.ms,
					...hits,
					assessment: assess(q.text, hits.results),
				};
			} else {
				const graph = new EvidenceGraph(index);
				result = {
					partial: report.partial,
					graphMs: graph.ms,
					graphPartial: graph.partial,
					...(action === "graph"
						? {
								scope: index.scope,
								nodes: [...graph.nodes.values()],
								edges: graph.edges,
							}
						: await investigateOffline(new Registry(graph), {
								query: opts.query,
								limits: { tokens: opts.budget },
							})),
				};
			}
			console.log(JSON.stringify(result, null, 2));
		} catch {
			console.error("Offline inspection failed. Check directory and limits.");
			process.exitCode = 1;
		}
	});
}

references(cli);
void cli.parseAsync();
