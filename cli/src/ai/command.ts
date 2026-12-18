import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { reportSchema } from "../report";
import { scan } from "../scan";
import { type Config, requireKey, settings } from "./client";
import { coverage, type Limits, Problem, prepare } from "./context";
import { analyze } from "./intelligence";
import { request } from "./prompts";

type Options = Limits & {
	path?: string;
	report?: string;
	output?: string;
	dryRun?: boolean;
	inspect?: boolean;
};
async function confirm() {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		return /^(y|yes)$/i.test(
			(
				await rl.question(
					"Send these source ranges and derived summaries to Groq? [y/N] ",
				)
			).trim(),
		);
	} finally {
		rl.close();
	}
}
function read(options: Options) {
	try {
		if (options.report)
			return reportSchema.parse(
				JSON.parse(readFileSync(options.report, "utf8").replace(/^\uFEFF/, "")),
			);
		return scan(options.path ?? ".");
	} catch {
		throw new Problem(
			options.report
				? "Invalid report. Supply a readable Phase 1 JSON report."
				: "Check --path and directory permissions.",
		);
	}
}
export async function run(
	options: Options,
	approve = confirm,
	execute = analyze,
	config: Config = settings(),
) {
	if (options.path && options.report)
		throw new Problem("Choose either --path or --report.");
	if (!options.dryRun && options.output && existsSync(options.output))
		throw new Problem("Output exists. Choose a new filename.");
	console.log(
		options.report ? "Validating local report..." : "Scanning repository...",
	);
	const report = read(options);
	console.log(
		"Preparing AI context from",
		report.selectedFiles.length,
		"selected files...",
	);
	const plan = prepare(report, options, config.key);
	const stats = coverage(plan, plan.batches.flat());
	console.log(
		"Provider Groq |",
		config.model,
		"|",
		plan.stage === "direct" ? "direct" : "hierarchical",
	);
	console.log(
		"Estimated input tokens per source request",
		plan.estimates.join(", "),
		"| synthesis reserve",
		plan.stage === "batch" ? options.maxInput : 0,
	);
	console.log(
		"Limits",
		options.maxRequests,
		"requests,",
		options.maxTotal,
		"estimated input tokens total,",
		options.maxOutput,
		"output tokens per request",
	);
	console.log(
		"Files included",
		stats.filesAnalyzed,
		"| partial",
		stats.filesPartial,
		"| omitted",
		stats.filesOmitted,
		"| filtered",
		stats.filteredFiles,
	);
	for (const [i, batch] of plan.batches.entries()) {
		console.log("Source request", i + 1, "of", plan.batches.length);
		for (const c of batch)
			console.log(
				JSON.stringify(c.path),
				`${c.startLine}-${c.endLine}`,
				c.reason,
			);
		if (options.inspect)
			console.log(
				JSON.stringify(request(plan.stage, batch)).replace(
					/[\p{Cf}\u007f-\u009f]/gu,
					(c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, "0")}`,
				),
			);
	}
	console.log(
		"Approved source content will leave this machine. Secret filters can miss values.",
	);
	if (!options.inspect)
		console.log(
			"Use --inspect to review exact prepared messages before approval.",
		);
	if (options.dryRun) {
		console.log("Dry run complete. No requests sent.");
		return;
	}
	requireKey(config);
	if (!(await approve())) {
		console.log("Cancelled. No requests sent.");
		return;
	}
	const result = await execute(plan, config);
	const m = result.analysisMetadata;
	console.log(
		"Analysis complete.",
		m.coverage,
		"coverage.",
		m.apiRequests,
		"requests.",
		m.failedBatches,
		"failed batches.",
	);
	console.log("Overview", JSON.stringify(result.overview.description));
	console.log(
		"Features",
		JSON.stringify(result.features.map((f) => [f.name, f.status])),
	);
	console.log("Architecture", JSON.stringify(result.architecture.description));
	console.log(
		"Slide suggestions",
		JSON.stringify(result.presentationOutline.map((s) => s.title)),
	);
	if (options.output) {
		try {
			writeFileSync(options.output, `${JSON.stringify(result, null, 2)}\n`, {
				flag: "wx",
				mode: 0o600,
			});
		} catch {
			throw new Problem(
				"Cannot create output. Choose a new filename in a writable folder.",
			);
		}
		console.log("Intelligence report saved locally.");
	}
}
