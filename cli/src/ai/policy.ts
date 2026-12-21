import type { Config } from "./client";
import type { Plan } from "./context";
import { Problem } from "./problem";
export const qwen = "qwen/qwen3.8-27b";
export const small = "openai/gpt-oss-20b",
	large = "openai/gpt-oss-120b",
	flash = "gemini-3.1-flash-lite";
export const groqModels = [small, large, qwen];
export function assertEligible(c: Config) {
	const provider = c.provider ?? "groq";
	if (!c.approved || !c.freeTier || !c.key.trim() || c.key === "your_key_here")
		throw new Problem(
			"Confirm provider consent, an unbilled free account and local credentials.",
		);
	if (provider === "groq" && groqModels.includes(c.model)) return;
	if (
		provider === "gemini" &&
		c.model === flash &&
		c.publicSource &&
		c.geminiEligible
	)
		return;
	throw new Problem(
		"Provider, model or data policy is ineligible. Gemini requires eligible public non-personal input.",
	);
}
export function safeId(id: unknown, key: string) {
	return typeof id === "string" &&
		/^[\w-]{1,100}$/.test(id) &&
		!id.includes(key) &&
		!/(gsk_|AIza)/.test(id)
		? id
		: undefined;
}
export function deadline(c: Config) {
	const timeout = AbortSignal.timeout(c.timeoutMs ?? 60000);
	return c.signal ? AbortSignal.any([c.signal, timeout]) : timeout;
}
export function parseDuration(value: unknown) {
	if (typeof value !== "string") return 0;
	return (
		[...value.matchAll(/([\d.]+)(ms|h|m|s)/g)].reduce(
			(n, [, v, u]) =>
				n +
				Number(v) *
					(u === "h" ? 3600000 : u === "m" ? 60000 : u === "s" ? 1000 : 1),
			0,
		) || 0
	);
}
export function resetMs(headers: Headers) {
	const retry = headers.get("retry-after") ?? "0";
	return Math.max(
		0,
		Number.isFinite(+retry)
			? Number(retry) * 1000
			: Date.parse(retry) - Date.now() || 0,
		...["tokens", "requests"].map((k) =>
			parseDuration(headers.get(`x-ratelimit-reset-${k}`)),
		),
	);
}

export function checkPublic(plan: Plan) {
	for (const c of plan.batches.flat())
		if (
			/\b(?:confidential|internal use only|personally identifiable)\b|[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(
				`${c.path}\n${c.content}`,
			)
		)
			throw new Problem("Possible private material. Gemini transfer blocked.");
}
