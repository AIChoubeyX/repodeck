import { setTimeout as sleep } from "node:timers/promises";
import { type Config, Failure, requireKey, send } from "./client";
import { coverage, type Plan, Problem } from "./context";
import { cost, request, type Stage } from "./prompts";
import {
	type Chunk,
	intelligence,
	moduleSchema,
	project,
	references,
	type Summary,
	validate,
} from "./schema";

export async function analyze(
	plan: Plan,
	config: Config,
	transport = send,
	wait = (ms: number) => sleep(ms),
	log = console.error,
) {
	requireKey(config);
	const start = Date.now();
	const { limits, batches } = plan;
	let apiRequests = 0,
		retries = 0,
		estimatedInputTokens = 0,
		failedBatches = 0;
	let inputTokens: number | null = null,
		outputTokens: number | null = null;
	const summaries: Summary[] = [];
	const chunks: Chunk[] = [];
	async function call<S extends typeof project | typeof moduleSchema>(
		stage: Stage,
		data: unknown,
		schema: S,
		sources: Chunk[],
	) {
		let correction = false,
			transient = 0;
		while (true) {
			const body = request(stage, data, correction);
			const estimate = cost(body);
			const reserve = stage === "batch" ? 1 : 0;
			if (
				estimate > limits.maxInput ||
				apiRequests + reserve >= limits.maxRequests ||
				estimatedInputTokens + estimate + reserve * limits.maxInput >
					limits.maxTotal
			)
				throw new Failure(
					"Analysis budget reached. Increase request or token limits.",
					0,
				);
			if (unsafeKey(body, config.key))
				throw new Problem("Credential detected. Transfer blocked.");
			if (correction || transient) retries++;
			apiRequests++;
			estimatedInputTokens += estimate;
			try {
				const response = await transport(
					config,
					body,
					stage === "batch"
						? Math.min(1200, limits.maxOutput)
						: limits.maxOutput,
				);
				if (response.usage) {
					inputTokens = (inputTokens ?? 0) + response.usage.prompt_tokens;
					outputTokens = (outputTokens ?? 0) + response.usage.completion_tokens;
				}
				log("Validating response...");
				try {
					const value = validate(
						schema,
						response.text,
						sources,
						stage === "aggregate" ? references(data) : undefined,
					);
					if (
						unsafeKey(value, config.key) ||
						/gsk_[\w-]{8,}/.test(JSON.stringify(value))
					)
						throw Error();
					return value;
				} catch {
					throw new Failure(
						"Invalid JSON or unsupported evidence. Try a smaller context or more output tokens.",
						undefined,
						true,
					);
				}
			} catch (error) {
				if (!(error instanceof Failure)) throw error;
				if (error.delay !== undefined && error.delay > 120000)
					throw new Problem(error.message);
				if (error.correct && !correction) {
					correction = true;
					log("Requesting one corrected response...");
					continue;
				}
				if (
					error.delay === undefined ||
					transient >= 2 ||
					apiRequests + reserve >= limits.maxRequests ||
					estimatedInputTokens + estimate + reserve * limits.maxInput >
						limits.maxTotal
				)
					throw error;
				const ms = Math.max(
					error.delay,
					1000 * 2 ** transient + Math.floor(Math.random() * 500),
				);
				transient++;
				log(`Retrying after ${Math.ceil(ms / 1000)} seconds...`);
				await wait(ms);
			}
		}
	}
	let result: ReturnType<typeof project.parse>;
	let trimmed = false;
	if (plan.stage === "direct") {
		chunks.push(...batches.flat());
		log("Analyzing project...");
		result = await call("direct", chunks, project, chunks);
	} else {
		for (const [i, batch] of batches.entries()) {
			log(`Analyzing batch ${i + 1} of ${batches.length}...`);
			try {
				const summary = await call("batch", batch, moduleSchema, batch);
				if (!references(summary).length)
					throw new Failure("No supported module findings.", undefined, true);
				summaries.push(summary);
				chunks.push(...batch);
			} catch (error) {
				if (
					!(error instanceof Failure) ||
					(!error.correct && error.delay === undefined)
				)
					throw error;
				if (error.delay) await wait(error.delay);
				failedBatches++;
				log(`Skipped batch. ${error.message}`);
			}
		}
		if (!summaries.length)
			throw new Problem("No usable batch results. Check limits and retry.");
		log("Combining module findings...");
		// Round-robin keeps the first finding from each module ahead of extra detail.
		const rows = summaries.map((s) => [...s.findings, ...s.evaluationMetrics]);
		const selected: unknown[] = [];
		for (let i = 0; i < Math.max(...rows.map((row) => row.length)); i++) {
			for (const row of rows) {
				const item = row[i];
				if (!item) continue;
				if (
					cost(request("aggregate", [...selected, item], true)) <=
					limits.maxInput
				)
					selected.push(item);
				else trimmed = true;
			}
		}
		if (!selected.length)
			throw new Problem("Increase --max-input for synthesis.");
		result = await call("aggregate", selected, project, chunks);
	}
	const stats = coverage(plan, chunks);
	if (trimmed || failedBatches || stats.coverage === "partial") {
		stats.coverage = "partial";
		result.limitations.push(
			"Partial coverage. Review omitted paths, filtered files, failed batches and line ranges.",
		);
	}
	if (trimmed)
		result.limitations.push("Some findings fit only in moduleSummaries.");
	return intelligence.parse({
		...result,
		schemaVersion: "1.0",
		moduleSummaries: summaries,
		analysisMetadata: {
			...stats,
			model: config.model,
			strategy: plan.stage === "direct" ? "direct" : "hierarchical",
			batchesProcessed: summaries.length,
			failedBatches,
			apiRequests,
			retries,
			estimatedInputTokens,
			inputTokens,
			outputTokens,
			durationMs: Date.now() - start,
		},
	});
}
function unsafeKey(value: unknown, key: string) {
	return JSON.stringify(value).includes(key);
}
