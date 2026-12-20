import { createHash } from "node:crypto";
import type { Config } from "./client";
import { type Plan, Problem } from "./context";
import { type Attempt, analyze, basic } from "./intelligence";
import { assertEligible } from "./policy";
import { promptVersion } from "./prompts";
import { provider, Router, type Scores, type Transport } from "./providers";

export const limits = {
	analyses: 10,
	presentations: 5,
	concurrency: 2,
	providerRequests: 50,
	providerTokens: 100000,
	maxContext: 1048576,
	timeoutMs: 60000,
	cooldownMs: 60000,
	cacheMs: 300000,
};
export function identity(
	user: string,
	plan: Plan,
	pool: Config[],
	scores: Scores = {},
) {
	const {
		maxInput,
		maxOutput,
		maxBatches,
		maxRequests,
		maxTotal,
		tokenMargin,
	} = plan.limits;
	return createHash("sha256")
		.update(
			JSON.stringify({
				user,
				repository: plan.fingerprint,
				filtered: plan.filtered,
				promptVersion,
				maxTotalOutput: plan.limits.maxTotalOutput,
				schema: "1.0",
				scores,
				maxInput,
				maxOutput,
				maxBatches,
				maxRequests,
				maxTotal,
				tokenMargin,
				routes: pool.map((c) => [provider(c).id, c.model, c.publicSource]),
				ranges: plan.batches.map((b) =>
					b.map((c) => [c.path, c.startLine, c.endLine]),
				),
			}),
		)
		.digest("hex");
}
type Result = Awaited<ReturnType<typeof analyze>>;
// One instance per trusted application process. Only the latest full result is cached.
export class AnalysisService {
	private active = 0;
	private day = "";
	private users = new Map<
		string,
		{ analyses: number; presentations: number }
	>();
	private usage = new Map<string, { requests: number; tokens: number }>();
	private cache?: { key: string; expires: number; result: Result };
	readonly router: Router;
	readonly policy: typeof limits;
	constructor(
		policy: Partial<typeof limits> = {},
		scores: Scores = {},
		private transport?: Transport,
	) {
		this.policy = { ...limits, ...policy };
		this.router = new Router(this.policy.cooldownMs, scores);
	}
	private daily() {
		const now = new Date().toISOString().slice(0, 10);
		if (now !== this.day) {
			this.day = now;
			this.users.clear();
			this.usage.clear();
		}
	}
	reserve(user: string, kind: "analyses" | "presentations") {
		this.daily();
		const counters = this.users.get(user) ?? { analyses: 0, presentations: 0 };
		if (!user.trim() || counters[kind] >= this.policy[kind])
			throw new Problem("Daily user limit reached.");
		counters[kind]++;
		this.users.set(user, counters);
	}
	async run(
		user: string,
		plan: Plan,
		approved: Config[],
		options: {
			basicOnFailure?: boolean;
			signal?: AbortSignal;
			progress?: (...s: string[]) => void;
		} = {},
	) {
		const { signal, progress } = options;
		signal?.throwIfAborted();
		const pool = approved.map((c) => ({
			...c,
			timeoutMs: this.policy.timeoutMs,
		}));
		const [primary, ...alternatives] = pool;
		if (!user.trim())
			throw new Problem("Missing user scope or approved free provider.");
		for (const c of pool) assertEligible(c);
		const sources = plan.batches.flat();
		if (
			sources.reduce((n, c) => n + Buffer.byteLength(c.content), 0) >
			this.policy.maxContext
		)
			throw new Problem("Context exceeds service limit.");
		if (!primary) {
			if (!options.basicOnFailure)
				throw new Problem("Missing approved free provider.");
			this.reserve(user, "analyses");
			return basic(plan);
		}
		const key = identity(user, plan, pool, this.router.scores);
		if (this.cache?.key === key && this.cache.expires > Date.now()) {
			progress?.(
				"Reusing validated report in this user scope. No new requests.",
			);
			return structuredClone(this.cache.result);
		}
		if (this.active >= this.policy.concurrency)
			throw new Problem("Concurrent job limit reached.");
		this.reserve(user, "analyses");
		this.active++;
		const ledger: Attempt[] = [];
		const start = Date.now();
		try {
			const result = await analyze(
				plan,
				primary,
				this.transport,
				undefined,
				progress,
				{
					signal,
					ledger,
					router: this.router,
					alternatives,
					cacheIdentity: key,
					allow: (c, tokens, future) => {
						this.daily();
						const id = provider(c).id;
						const usage = this.usage.get(id) ?? { requests: 0, tokens: 0 };
						if (
							usage.requests + future.requests >=
								this.policy.providerRequests ||
							usage.tokens + tokens + future.tokens > this.policy.providerTokens
						)
							return false;
						usage.requests++;
						usage.tokens += tokens;
						this.usage.set(id, usage);
						return true;
					},
					record: (c, extra) => {
						const u = this.usage.get(provider(c).id);
						if (u) u.tokens += extra;
					},
				},
			);
			if (
				result.analysisMetadata.mode === "ai" &&
				result.analysisMetadata.coverage === "full" &&
				this.policy.cacheMs > 0
			)
				this.cache = {
					key,
					expires: Date.now() + this.policy.cacheMs,
					result: structuredClone(result),
				};
			return result;
		} catch (e) {
			signal?.throwIfAborted();
			if (!options.basicOnFailure || !(e instanceof Problem)) throw e;
			progress?.("AI unavailable. Returning local analysis.");
			return basic(plan, ledger, Date.now() - start);
		} finally {
			this.active--;
		}
	}
}
