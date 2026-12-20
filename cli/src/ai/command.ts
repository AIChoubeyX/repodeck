import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createInterface } from "node:readline/promises";
import { reportSchema } from "../report";
import { scan } from "../scan";
import { type Config, settings } from "./client";
import { coverage, type Limits, Problem, prepare } from "./context";
import type { analyze } from "./intelligence";
import { checkPublic, flash, large, qwen, small } from "./policy";
import { request } from "./prompts";
import { geminiPayload } from "./providers";
import { AnalysisService } from "./service";

type Local = Config & Partial<ReturnType<typeof settings>>;
export function candidates(
	config: Local,
	selection = "groq",
	publicSource = false,
) {
	const pool: Config[] = [];
	for (const choice of new Set(selection.split(","))) {
		if (choice === "groq" || choice === "groq-alt" || choice === "qwen")
			pool.push({
				provider: "groq",
				model:
					choice === "qwen"
						? qwen
						: choice === "groq"
							? config.model
							: config.model === small
								? large
								: small,
				key: config.key,
				freeTier: config.freeTier,
				publicSource,
			});
		else if (choice === "gemini") {
			if (!publicSource)
				throw new Problem(
					"Gemini requires --public-source and eligible non-sensitive data.",
				);
			pool.push({
				provider: "gemini",
				model: flash,
				key: config.geminiKey ?? "",
				freeTier: config.geminiFree,
				geminiEligible: config.geminiEligible,
				publicSource,
			});
		} else
			throw new Problem(
				"Use --providers groq,groq-alt,qwen,gemini or a subset.",
			);
	}
	return pool.filter(
		(c, i) => pool.findIndex((p) => p.model === c.model) === i,
	);
}
type Options = Limits & {
	path?: string;
	report?: string;
	output?: string;
	basic?: boolean;
	dryRun?: boolean;
	inspect?: boolean;
	providers?: string;
	publicSource?: boolean;
};
async function confirm() {
	const rl = createInterface({ input: process.stdin, output: process.stdout });
	try {
		return /^(y|yes)$/i.test(
			(
				await rl.question(
					"Send these source ranges and derived summaries to the listed providers, including fallbacks? [y/N] ",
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
	execute?: typeof analyze,
	config: Local = options.basic
		? settings({ ...process.env, GROQ_MODEL: small })
		: settings(),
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
	const requested = options.basic
		? []
		: candidates(config, options.providers, options.publicSource);
	const pool = requested.filter(
		(c) =>
			options.dryRun ||
			(c.key && c.freeTier && (c.provider !== "gemini" || c.geminiEligible)),
	);

	const google = pool.some((c) => c.provider === "gemini");
	const limits = {
		...options,
		tokenMargin: google
			? Math.max(55, options.tokenMargin)
			: options.tokenMargin,
	};
	const plan = prepare(report, limits, [config.key, config.geminiKey ?? ""]);
	if (!pool.length) {
		if (options.dryRun) return;
		return save(
			await new AnalysisService().run("local", plan, [], {
				basicOnFailure: true,
			}),
			options,
		);
	}
	if (google) checkPublic(plan);
	console.log(
		"Eligible destinations",
		pool.map((c) => [c.provider, c.model]),
	);
	if (pool.some((c) => c.provider === "groq"))
		console.log(
			"Groq may retain abuse and reliability logs for 30 days unless ZDR is enabled.",
		);
	if (google)
		console.log(
			"Gemini free may use content for training and human review. Approve only public, non-personal material for eligible adults and regions.",
		);
	if (pool.length < requested.length)
		console.log("Skipped unconfigured or ineligible destinations.");

	const stats = coverage(plan, plan.batches.flat());
	console.log(
		"Structured schema with one JSON fallback per eligible model",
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
		"Input margin",
		`${limits.tokenMargin}% | Limits`,
		options.maxRequests,
		"requests,",
		options.maxTotal,
		"budgeted input tokens total,",
		options.maxOutput,
		"output tokens per request, combined ceiling",
		limits.maxTotalOutput ?? limits.maxRequests * limits.maxOutput,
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
			for (const c of pool)
				for (const fallback of [false, true])
					console.log(
						JSON.stringify(
							c.provider === "gemini"
								? geminiPayload(
										request(plan.stage, batch, fallback),
										plan.stage === "batch"
											? Math.min(1200, limits.maxOutput)
											: limits.maxOutput,
									)
								: request(plan.stage, batch, fallback),
							null,
							2,
						).replace(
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

	if (!(await approve())) {
		console.log("Cancelled. No requests sent.");
		return;
	}
	const approved = pool.map((c) => ({ ...c, approved: true }));
	const result = execute
		? await execute(plan, approved[0] ?? config)
		: await new AnalysisService().run("local", plan, approved, {
				basicOnFailure: true,
				progress: console.error,
			});

	save(result, options);
}
function save(result: Awaited<ReturnType<typeof analyze>>, options: Options) {
	const m = result.analysisMetadata;
	console.log("Intelligence mode", m.mode);
	console.log(
		"Analysis complete.",
		m.coverage,
		"coverage.",
		m.apiRequests,
		"requests.",
		m.failedBatches,
		"failed batches.",
	);
	console.log(
		"Local findings",
		result.detectedFacts?.length ?? 0,
		"Review groups",
		m.reviewGroups?.length ?? 0,
	);
	if (m.reviewGroups)
		console.log(
			"Top local groups",
			JSON.stringify(
				m.reviewGroups.slice(0, 5).map((g) => [g.category, g.title]),
			),
		);
	console.log("Overview", JSON.stringify(result.overview.description));
	console.log(
		"Features",
		JSON.stringify(result.features.map((f) => [f.name, f.status])),
	);
	console.log("Architecture", JSON.stringify(result.architecture.description));
	console.log("Response modes", m.responseModes?.join(", "));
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
