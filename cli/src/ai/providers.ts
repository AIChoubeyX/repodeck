import { z } from "zod";
import { type Config, Failure, send } from "./client";
import { Problem } from "./context";
import {
	assertEligible,
	deadline,
	flash,
	groqModels,
	large,
	parseDuration,
	qwen,
	resetMs,
	safeId,
	small,
} from "./policy";
import type { request, Stage } from "./prompts";
export type ProviderId = "groq" | "gemini" | "openrouter";
export type Body = ReturnType<typeof request>;
export type Reply = {
	text: string;
	usage?: { prompt_tokens: number; completion_tokens: number } | null;
	finishReason?: string;
	requestId?: string;
	reasoning?: number;
};
export type Transport = (
	config: Config,
	body: Body,
	max: number,
) => Promise<Reply>;
export interface Provider {
	id: ProviderId;
	models: string[];
	context: number;
	completion: number;
	schema: boolean;
	json: boolean;
	send: Transport;
}
const usage = z.number().int().nonnegative();
const envelope = z.object({
	responseId: z.string().optional(),
	promptFeedback: z.object({ blockReason: z.string().optional() }).optional(),
	candidates: z.array(
		z.object({
			finishReason: z.string().optional(),
			content: z
				.object({
					parts: z.array(
						z.object({
							text: z.string().optional(),
							thought: z.boolean().optional(),
						}),
					),
				})
				.optional(),
		}),
	),
	usageMetadata: z
		.object({
			promptTokenCount: usage,
			candidatesTokenCount: usage,
			thoughtsTokenCount: usage.optional(),
		})
		.optional(),
});
// Narrow the generated schema to Gemini's supported keyword subset.
// Local Zod validation still enforces the original constraints.
function googleSchema(schema: unknown) {
	return JSON.parse(
		JSON.stringify(schema, (key, value) => {
			if (["$schema", "minLength"].includes(key)) return undefined;
			if (key === "maximum" && value === Number.MAX_SAFE_INTEGER)
				return undefined;
			if (value?.exclusiveMinimum === 0 && value.type === "integer") {
				const { exclusiveMinimum, ...rest } = value;
				return { ...rest, minimum: 1 };
			}
			return value;
		}),
	);
}
export function geminiPayload(body: Body, max: number) {
	const [system, user] = body.messages;
	const format = body.response_format;
	return {
		systemInstruction: { parts: [{ text: system?.content }] },
		contents: [{ role: "user", parts: [{ text: user?.content }] }],
		generationConfig: {
			maxOutputTokens: max,
			responseMimeType: "application/json",
			responseJsonSchema:
				"json_schema" in format
					? googleSchema(format.json_schema.schema)
					: undefined,
		},
	};
}
export const gemini: Provider = {
	id: "gemini",
	models: [flash],
	context: 1048576,
	completion: 65536,
	schema: true,
	json: true,
	async send(c, body, max) {
		assertEligible(c);
		if (c.provider !== "gemini") throw new Problem("Gemini consent required.");
		try {
			const r = await fetch(
				`https://generativelanguage.googleapis.com/v1beta/models/${flash}:generateContent`,
				{
					method: "POST",
					redirect: "error",
					headers: {
						"x-goog-api-key": c.key,
						"Content-Type": "application/json",
					},
					signal: deadline(c),
					body: JSON.stringify(geminiPayload(body, max)),
				},
			);
			const data = await r.json().catch(() => null);
			if (!r.ok) {
				const status = r.status;
				const reason = data?.error?.details?.find?.(
					(x: { reason?: string }) => x.reason,
				)?.reason;
				const retry = data?.error?.details?.find?.(
					(x: { retryDelay?: string }) => x.retryDelay,
				)?.retryDelay;
				const kind =
					status === 401 || status === 403 || reason === "API_KEY_INVALID"
						? "auth"
						: status === 429
							? "quota"
							: status === 408
								? "timeout"
								: status >= 500
									? "server"
									: status === 404
										? "model"
										: "request";
				const delay = ["quota", "timeout", "server"].includes(kind)
					? Math.max(resetMs(r.headers), parseDuration(retry))
					: undefined;
				throw new Failure(
					`Gemini HTTP ${status} (${kind}). Check free quota, credentials and model availability.`,
					delay,
					false,
					kind,
				);
			}
			if (data?.promptFeedback?.blockReason)
				throw new Failure("Gemini safety block.", undefined, false, "policy");
			const parsed = envelope.safeParse(data);
			if (!parsed.success)
				throw new Failure("Invalid Gemini response.", undefined, true);
			const candidate = parsed.data.candidates[0];
			const finish = candidate?.finishReason;
			if (finish && finish !== "STOP")
				throw new Failure(
					"Gemini stopped before completion. Check safety and output limits.",
					undefined,
					false,
					finish === "MAX_TOKENS" ? "context" : "policy",
				);
			const u = parsed.data.usageMetadata;
			return {
				text:
					candidate?.content?.parts
						.filter((p) => !p.thought)
						.map((p) => p.text ?? "")
						.join("") ?? "",
				usage: u
					? {
							prompt_tokens: u.promptTokenCount,
							completion_tokens:
								u.candidatesTokenCount + (u.thoughtsTokenCount ?? 0),
						}
					: undefined,
				requestId: safeId(parsed.data.responseId, c.key),
				finishReason: safeId(finish, c.key),
				reasoning: u?.thoughtsTokenCount,
			};
		} catch (e) {
			if (e instanceof Failure) throw e;
			c.signal?.throwIfAborted();
			const timed = e instanceof Error && e.name === "TimeoutError";
			throw new Failure(
				timed ? "Gemini timeout." : "Cannot reach Gemini.",
				0,
				false,
				timed ? "timeout" : "network",
			);
		}
	},
};
export const groq: Provider = {
	id: "groq",
	models: groqModels,
	context: 131072,
	completion: 65536,
	schema: true,
	json: true,
	send,
};
export function provider(c: Config) {
	return c.provider === "gemini" ? gemini : groq;
}
export type Scores = Partial<
	Record<
		| Stage
		| "summary"
		| "business"
		| "architecture"
		| "correction"
		| "presentation",
		Record<string, number>
	>
>;
export class Router {
	private blocked = new Map<string, number>();
	constructor(
		readonly cooldown = 60000,
		readonly scores: Scores = {},
	) {}
	block(c: Config, error: Failure) {
		const key = error.category === "model" ? c.model : provider(c).id;
		this.blocked.set(
			key,
			Date.now() + Math.max(this.cooldown, error.delay ?? 0),
		);
	}
	routes(pool: Config[], stage: keyof Scores, input: number, output: number) {
		const eligible = pool.filter((c) => {
			const p = provider(c);
			return (
				c.key &&
				c.freeTier &&
				c.approved &&
				p.models.includes(c.model) &&
				p.schema &&
				p.json &&
				input + output <= p.context &&
				output <= (c.model === qwen ? 16384 : p.completion) &&
				[p.id, c.model].every((k) => (this.blocked.get(k) ?? 0) <= Date.now())
			);
		});
		const scores =
			this.scores[stage] ??
			(stage === "direct"
				? this.scores.business
				: stage === "batch"
					? this.scores.summary
					: stage === "aggregate"
						? this.scores.architecture
						: undefined);
		if (!scores) {
			const preferred =
				stage === "batch" ||
				stage === "aggregate" ||
				stage === "architecture" ||
				stage === "business"
					? large
					: small;
			// Rank only the GPT slots. Preserve explicit independent provider positions.
			const ranked = eligible
				.filter((c) => c.model === small || c.model === large)
				.sort(
					(a, b) =>
						Number(b.model === preferred) - Number(a.model === preferred),
				);
			return eligible.map((c) =>
				c.model === small || c.model === large ? (ranked.shift() ?? c) : c,
			);
		}
		return eligible.sort(
			(a, b) => (scores?.[b.model] ?? 0) - (scores?.[a.model] ?? 0),
		);
	}
}
