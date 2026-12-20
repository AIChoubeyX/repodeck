import { setTimeout as sleep } from "node:timers/promises";
import type { z } from "zod";
import { type Config, Failure, requireKey } from "./client";
import { coverage, type Plan, Problem } from "./context";
import { Diagnostic, Draft, emptyProject } from "./contract";
import { reconcile } from "./facts";
import { assertEligible, checkPublic } from "./policy";
import { cost, plannedCost, request, type Stage } from "./prompts";
import { provider, Router, type Transport } from "./providers";
import { prioritize } from "./review";
import {
	type Chunk,
	intelligence,
	moduleSchema,
	project,
	references,
	type Summary,
	validate,
} from "./schema";

export type Attempt = NonNullable<
	z.infer<typeof intelligence>["analysisMetadata"]["attempts"]
>[number];
export type Execution = {
	ledger?: Attempt[];
	alternatives?: Config[];
	router?: Router;
	signal?: AbortSignal;
	cacheIdentity?: string;
	allow?: (
		c: Config,
		tokens: number,
		future: { requests: number; tokens: number },
	) => boolean;
	record?: (c: Config, extra: number) => void;
};
export async function analyze(
	plan: Plan,
	config: Config,
	transport: Transport | undefined = undefined,
	wait = (ms: number) => sleep(ms),
	log: (...messages: string[]) => void = () => {},
	options: Execution = {},
) {
	requireKey(config);
	const pool = [config, ...(options.alternatives ?? [])];
	if (pool.some((c) => c.provider === "gemini")) checkPublic(plan);
	for (const c of pool) assertEligible(c);
	const router = options.router ?? new Router();
	const attempts: Attempt[] = options.ledger ?? [];
	const unavailable: string[] = [];
	let last = config;
	const signal = options.signal ?? config.signal;
	signal?.throwIfAborted();

	const start = Date.now();
	const { limits, batches } = plan;
	const responseModes: ("json_schema" | "json_object")[] = [];
	let budgetedInputTokens = 0,
		reservedOutput = 0;
	const outputLimit =
		limits.maxTotalOutput ?? limits.maxRequests * limits.maxOutput;
	const moduleCap = Math.min(1200, limits.maxOutput);
	const marginCap = pool.some((c) => c.provider === "gemini")
		? Math.max(55, limits.tokenMargin)
		: limits.tokenMargin;
	const batchCosts =
		plan.stage === "batch"
			? batches.map((b) => cost(request("batch", b), marginCap))
			: [];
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
		index = 0,
	) {
		// Protect each untouched module and one full synthesis before any dispatch.
		const later = stage === "batch" ? batchCosts.slice(index + 1) : [];
		const reserve = stage === "batch" ? later.length + 1 : 0;
		const futureInput = reserve
			? limits.maxInput + later.reduce((a, b) => a + b, 0)
			: 0;
		const futureOutput = reserve
			? limits.maxOutput + later.length * moduleCap
			: 0;
		const max = stage === "batch" ? moduleCap : limits.maxOutput;
		const fits = (estimate: number) =>
			estimate <= limits.maxInput &&
			apiRequests + reserve < limits.maxRequests &&
			budgetedInputTokens + estimate + futureInput <= limits.maxTotal &&
			reservedOutput + max + futureOutput <= outputLimit;
		const allowed = stage === "aggregate" ? references(data) : undefined;
		const draft = new Draft(sources, allowed);
		const tried = new Set<Config>();
		const routes = router.routes(
			pool,
			stage,
			limits.maxInput,
			limits.maxOutput,
		);
		let failure: Failure | undefined;
		let active = config;
		for (const route of routes) {
			if (
				tried.has(route) ||
				!router.routes([route], stage, limits.maxInput, limits.maxOutput).length
			)
				continue;
			try {
				tried.add(route);
				return await attempt(route);
			} catch (error) {
				if (!(error instanceof Failure) || error.category === "policy")
					throw error;
				failure = error;
				if (draft.stop) break;
				if (error.category === "budget") continue;
				if (error.category !== "validation") router.block(active, error);
				if (routes.length > 1)
					log(error.message, "Checking remaining approved models.");
			}
		}
		if (draft.usable && draft.missing.length) {
			unavailable.push(...draft.missing.map((k) => `${stage} ${k}`));
			return draft.build(schema, allowed);
		}
		throw (
			failure ??
			new Failure(
				"No approved free provider available. Check quotas, cooldowns and context size.",
				undefined,
				false,
				"unavailable",
			)
		);
		async function attempt(route: Config) {
			let correction = false,
				transient = 0;
			while (true) {
				signal?.throwIfAborted();
				active = route;
				const body = request(
					stage,
					data,
					correction,
					draft.missing,
					draft.hints,
				);
				const margin =
					route.provider === "gemini"
						? Math.max(55, limits.tokenMargin)
						: limits.tokenMargin;
				const estimate = cost(body, margin);
				if (!fits(estimate))
					throw new Failure(
						"Analysis budget reached. Increase request or token limits.",
						0,
						false,
						"budget",
					);
				if (pool.some((c) => unsafeKey(body, c.key)))
					throw new Problem("Credential detected. Transfer blocked.");
				const shared = pool.every((c) => provider(c).id === provider(route).id);
				if (
					options.allow &&
					!options.allow(route, estimate + max, {
						requests: shared ? reserve : 0,
						tokens: shared ? futureInput + futureOutput : 0,
					})
				)
					throw new Failure(
						"Local provider quota exhausted.",
						reserve ? 0 : undefined,
						false,
						reserve ? "budget" : "quota",
					);
				if (correction || transient || route !== routes[0]) retries++;
				const started = Date.now();
				const entry: Attempt = {
					provider: provider(route).id,
					model: route.model,
					stage,
					retry: correction || transient > 0 || route !== routes[0],
					mode: body.response_format.type,
					estimatedInput: estimate,
					input: null,
					output: null,
					durationMs: 0,
					valid: false,
					failure: null,
				};
				attempts.push(entry);
				log("Using", entry.provider, route.model, entry.mode);

				apiRequests++;
				reservedOutput += max;
				estimatedInputTokens += estimate;
				budgetedInputTokens += estimate;
				responseModes.push(correction ? "json_object" : "json_schema");
				try {
					const response = await (transport ?? provider(route).send)(
						{ ...route, signal },
						body,
						max,
					);
					signal?.throwIfAborted();
					entry.reasoning = response.reasoning;
					entry.finishReason = response.finishReason;
					entry.requestId = response.requestId;
					if (response.usage) {
						entry.input = response.usage.prompt_tokens;
						entry.output = response.usage.completion_tokens;
						reservedOutput += Math.max(0, entry.output - max);
						options.record?.(
							route,
							Math.max(0, entry.input - estimate) +
								Math.max(0, entry.output - max),
						);

						budgetedInputTokens += Math.max(
							0,
							response.usage.prompt_tokens - estimate,
						);
						inputTokens = (inputTokens ?? 0) + response.usage.prompt_tokens;
						outputTokens =
							(outputTokens ?? 0) + response.usage.completion_tokens;
					}
					if (entry.finishReason === "content_filter")
						throw new Failure("Safety block.", undefined, false, "policy");
					if (entry.finishReason === "length")
						throw new Failure(
							"Completion limit reached.",
							undefined,
							false,
							"context",
						);
					log("Validating response...");
					try {
						draft.accept(
							response.text,
							stage === "batch",
							pool.map((c) => c.key),
						);
						const value = draft.build(schema, allowed);
						entry.valid = true;
						entry.durationMs = Date.now() - started;
						last = route;
						return value;
					} catch (cause) {
						if (draft.hints.length)
							entry.rejections = draft.hints.map(
								({ subject, reason, needed }) => ({ subject, reason, needed }),
							);
						if (draft.usable) last = route;
						entry.failure =
							cause instanceof Diagnostic ? cause.message : "invalid_evidence";
						throw new Failure(
							"Invalid JSON or unsupported evidence. Try a smaller context or more output tokens.",
							undefined,
							true,
						);
					}
				} catch (error) {
					signal?.throwIfAborted();
					if (!(error instanceof Failure)) throw error;
					entry.failure ??= error.category;
					entry.durationMs = Date.now() - started;
					entry.requestId ??= error.requestId;
					if (
						["server", "network", "timeout", "quota"].includes(
							error.category,
						) &&
						routes.length > 1
					)
						throw error;
					if (error.delay !== undefined && error.delay > 120000) throw error;
					if (
						error.correct &&
						!draft.stop &&
						!correction &&
						fits(
							cost(
								request(stage, data, true, draft.missing, draft.hints),
								margin,
							),
						)
					) {
						if (router.scores.correction) {
							route =
								router.routes(
									pool.filter((c) => c === route || !tried.has(c)),
									"correction",
									limits.maxInput,
									limits.maxOutput,
								)[0] ?? route;
							tried.add(route);
						}
						correction = true;
						log(
							error.message,
							"Trying JSON object mode once with local validation...",
						);
						continue;
					}
					if (
						correction ||
						error.delay === undefined ||
						transient >= 2 ||
						!fits(estimate)
					)
						throw error;
					const ms = Math.max(
						error.delay,
						1000 * 2 ** transient + Math.floor(Math.random() * 500),
					);
					transient++;
					log(`Retrying after ${Math.ceil(ms / 1000)} seconds...`);
					await (signal ? sleep(ms, undefined, { signal }) : wait(ms));
				}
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
				const summary = await call("batch", batch, moduleSchema, batch, i);

				summaries.push(summary);
				chunks.push(...batch);
			} catch (error) {
				if (!(error instanceof Failure) || error.category === "policy")
					throw error;
				signal?.throwIfAborted();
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
					plannedCost("aggregate", [...selected, item], limits.tokenMargin) <=
					limits.maxInput
				)
					selected.push(item);
				else trimmed = true;
			}
		}
		try {
			if (!selected.length)
				throw new Problem("Increase --max-input for synthesis.");
			result = await call("aggregate", selected, project, chunks);
		} catch (e) {
			signal?.throwIfAborted();
			if (
				!(e instanceof Problem) ||
				(e instanceof Failure && e.category === "policy")
			)
				throw e;
			unavailable.push("project synthesis");
			result = emptyProject();
		}
	}
	const stats = coverage(plan, chunks);
	if (stats.coverage === "partial") unavailable.push("source ranges");
	if (trimmed || failedBatches || stats.coverage === "partial") {
		stats.coverage = "partial";
		result.limitations.push(
			"Partial coverage. Review omitted paths, filtered files, failed batches and line ranges.",
		);
	}
	if (trimmed)
		result.limitations.push("Some findings fit only in moduleSummaries.");
	const detectedFacts = reconcile(result, batches.flat(), summaries);
	validate(project, JSON.stringify(result), batches.flat());
	if (failedBatches) unavailable.push("module findings");
	if (unavailable.length)
		result.limitations.push(
			`Unavailable AI sections: ${unavailable.join(", ")}`,
		);
	result.limitations.push(
		"AI explanations are interpretations. Evidence references are checked, meaning requires review.",
	);
	return intelligence.parse({
		detectedFacts,
		...result,
		schemaVersion: "1.0",
		moduleSummaries: summaries,
		analysisMetadata: {
			...stats,
			mode:
				unavailable.length || stats.coverage === "partial" ? "partial" : "ai",
			unavailable,
			reviewGroups: prioritize(detectedFacts),
			localRanges: coverage(plan, batches.flat()).ranges,
			behaviorCoverage: representation(result, detectedFacts),
			provider: provider(last).id,
			model: last.model,
			attempts,
			repositoryFingerprint: plan.fingerprint,
			cacheIdentity: options.cacheIdentity,
			responseModes,
			budgetedInputTokens,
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

function representation(
	result: ReturnType<typeof project.parse>,
	facts: ReturnType<typeof reconcile>,
) {
	const behaviors = facts.filter((f) =>
		["route", "schema", "behavior"].includes(f.kind),
	);
	const claims = [
		...result.features,
		...result.apiEndpoints,
		...result.dataModels,
	];
	return {
		identified: behaviors.length,
		represented: behaviors.filter((f) =>
			claims.some(
				(c) =>
					c.name === f.name &&
					c.evidence.some(
						(e) =>
							e.path === f.evidence.path &&
							e.startLine <= f.evidence.startLine &&
							e.endLine >= f.evidence.endLine,
					),
			),
		).length,
	};
}
export function basic(plan: Plan, attempts: Attempt[] = [], durationMs = 0) {
	const result = emptyProject(),
		chunks = plan.batches.flat();
	const detectedFacts = reconcile(result, chunks, []);
	validate(project, JSON.stringify(result), chunks);
	result.limitations.push(
		"Basic local analysis only. Syntax does not verify runtime behavior. Retry AI enhancement later.",
	);
	const total = (field: "input" | "output") =>
		attempts.some((a) => a[field] != null)
			? attempts.reduce((sum, a) => sum + (a[field] ?? 0), 0)
			: null;
	return intelligence.parse({
		...result,
		detectedFacts,
		schemaVersion: "1.0",
		moduleSummaries: [],
		analysisMetadata: {
			...coverage(plan, chunks),
			mode: "basic",
			unavailable: ["AI overview", "AI findings"],
			reviewGroups: prioritize(detectedFacts),
			localRanges: coverage(plan, chunks).ranges,
			behaviorCoverage: representation(result, detectedFacts),
			provider: "local",
			model: "none",
			attempts,
			repositoryFingerprint: plan.fingerprint,
			responseModes: attempts.map((a) => a.mode),
			strategy: plan.stage === "direct" ? "direct" : "hierarchical",
			batchesProcessed: 0,
			failedBatches: 0,
			apiRequests: attempts.length,
			retries: attempts.filter((a) => a.retry).length,
			budgetedInputTokens: attempts.reduce(
				(sum, a) => sum + Math.max(a.estimatedInput, a.input ?? 0),
				0,
			),
			estimatedInputTokens: attempts.reduce(
				(sum, a) => sum + a.estimatedInput,
				0,
			),
			inputTokens: total("input"),
			outputTokens: total("output"),
			durationMs,
		},
	});
}
