import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";
import {
	assertEligible,
	deadline,
	groqModels,
	qwen,
	resetMs,
	safeId,
} from "./policy";
import { Problem } from "./problem";
import type { request } from "./prompts";
export type Config = {
	onLimits?: (requests: string | null, tokens: string | null) => void;
	model: string;
	key: string;
	provider?: "groq" | "gemini";
	approved?: boolean;
	freeTier?: boolean;
	publicSource?: boolean;
	geminiEligible?: boolean;
	timeoutMs?: number;
	signal?: AbortSignal;
};
export function settings(env = process.env) {
	const path = resolve(__dirname, "../../../.env");
	let local: Record<string, string | undefined> = {};
	if (lstatSync(path, { throwIfNoEntry: false })?.isFile())
		local = parseEnv(readFileSync(path, "utf8"));
	const model = env.GROQ_MODEL ?? local.GROQ_MODEL ?? "openai/gpt-oss-20b";
	const key = (env.GROQ_API_KEY ?? local.GROQ_API_KEY ?? "").trim();
	if (!groqModels.includes(model))
		throw new Problem(
			"Set GROQ_MODEL to a supported free model in RepoDeck's root .env.",
		);
	return {
		model,
		key,
		freeTier: (env.GROQ_FREE_ONLY ?? local.GROQ_FREE_ONLY) === "true",
		geminiKey: (env.GEMINI_API_KEY ?? local.GEMINI_API_KEY ?? "").trim(),
		geminiFree: (env.GEMINI_FREE_ONLY ?? local.GEMINI_FREE_ONLY) === "true",
		geminiEligible: (env.GEMINI_ELIGIBLE ?? local.GEMINI_ELIGIBLE) === "true",
	};
}

export function requireKey(config: Config) {
	if (config.provider === "gemini" && !config.key)
		throw new Problem("Set GEMINI_API_KEY.");
	if (!config.key || config.key === "your_key_here")
		throw new Problem(
			"Set GROQ_API_KEY in RepoDeck's root .env or environment before sending.",
		);
}
export class Failure extends Problem {
	constructor(
		message: string,
		readonly delay?: number,
		readonly correct = false,
		readonly category: string = correct
			? "validation"
			: delay !== undefined
				? "network"
				: "request",
		readonly requestId?: string,
	) {
		super(message);
	}
}
const envelope = z.object({
	choices: z.array(
		z.object({
			message: z.object({ content: z.string().nullable() }),
			finish_reason: z.string().optional(),
		}),
	),
	usage: z
		.object({
			prompt_tokens: z.number().int().nonnegative(),
			completion_tokens: z.number().int().nonnegative(),
			completion_tokens_details: z
				.object({ reasoning_tokens: z.number().int().nonnegative().optional() })
				.nullish(),
		})
		.nullish(),
});

// Provider messages can echo prompts or generated content. Only carry known diagnostics.
async function rejection(response: Response, key: string) {
	const status = response.status;
	const data = await response.json().catch(() => null);
	const error = data?.error;
	const message = typeof error?.message === "string" ? error.message : "";
	function tag(value: unknown, pattern = /^[a-z][a-z0-9_]{0,63}$/) {
		return typeof value === "string" &&
			pattern.test(value) &&
			!value.includes(key) &&
			!value.startsWith("gsk_")
			? value
			: "unavailable";
	}
	const code = tag(error?.code);
	const type = tag(error?.type);
	const id = tag(
		response.headers.get("x-request-id") ??
			data?.request_id ??
			data?.x_groq?.id,
		/^req_[a-zA-Z0-9_-]{1,80}$/,
	);
	const prefix =
		"Groq HTTP " +
		status +
		" | code=" +
		code +
		" | type=" +
		type +
		" | request=" +
		id +
		". ";
	let detail =
		"Invalid request parameters. Check response_format and model settings.";
	let delay: number | undefined;
	let correct = false;
	if (status === 401 || status === 403)
		detail =
			"Authentication or access denied. Check your Groq API key and model permissions.";
	else if (status === 429 || status >= 500 || status === 408) {
		const retry = response.headers.get("retry-after") ?? "0";
		const ms = Number.isFinite(Number(retry))
			? Number(retry) * 1000
			: Date.parse(retry) - Date.now();
		delay = Math.max(0, ms || 0, resetMs(response.headers));
		detail =
			status === 429
				? "Rate limit reached. Try later."
				: status === 408
					? "Provider request timed out."
					: "Provider server error. Try later.";
	} else if (
		status === 404 ||
		code === "model_not_found" ||
		code === "model_decommissioned"
	)
		detail = "Model unavailable. Check GROQ_MODEL and account access.";
	else if (status === 413 || code === "context_length_exceeded")
		detail = "Context limit exceeded. Reduce --max-input or --max-output.";
	else if (message.startsWith("max completion tokens reached"))
		detail =
			"max completion tokens reached before generating a valid document. Increase --max-output.";
	else if (code === "output_parse_failed") {
		detail = "Groq could not parse model output.";
		correct = true;
	} else if (code === "json_validate_failed") {
		detail = "Generated JSON failed schema validation. Try a smaller context.";
		if (
			message.includes("/architecture/required") &&
			message.includes("missing properties: 'description'")
		)
			detail = "Generated JSON missing required architecture.description.";
		correct = true;
	} else if (/invalid JSON schema|response_format.*schema/i.test(message)) {
		detail =
			"Invalid JSON schema for response_format. Check the provider schema.";
		if (message.includes("/properties/projectName/anyOf"))
			detail += " /properties/projectName/anyOf:";
		if (message.includes("anyOf branches must be disambiguated"))
			detail +=
				" anyOf branches must be disambiguated via a required discriminator (const/enum) or by key-set exclusion with additionalProperties:false.";
	} else {
		const parameter = message.match(
			/\b(reasoning_effort|max_completion_tokens|response_format|messages|temperature|reasoning_format)\b/,
		)?.[1];
		if (parameter) detail = `Invalid request parameter. Check ${parameter}.`;
	}
	const kind = correct
		? "validation"
		: status === 401 || status === 403
			? "auth"
			: status === 429
				? "quota"
				: status >= 500
					? "server"
					: status === 408
						? "timeout"
						: status === 404 ||
								code === "model_not_found" ||
								code === "model_decommissioned"
							? "model"
							: status === 413 || code === "context_length_exceeded"
								? "context"
								: "request";
	return new Failure(
		prefix + detail,
		delay,
		correct,
		kind,
		id === "unavailable" ? undefined : id,
	);
}
export async function send(
	config: Config,
	body: ReturnType<typeof request>,
	max: number,
) {
	assertEligible(config);
	if (config.provider && config.provider !== "groq")
		throw new Problem("Groq consent required.");
	try {
		const response = await fetch(
			"https://api.groq.com/openai/v1/chat/completions",
			{
				method: "POST",
				redirect: "error",
				headers: {
					Authorization: `Bearer ${config.key}`,
					"Content-Type": "application/json",
				},
				signal: deadline(config),
				body: JSON.stringify({
					...body,
					model: config.model,
					max_completion_tokens: max,
					reasoning_effort: config.model === qwen ? "none" : "low",
				}),
			},
		);
		config.onLimits?.(
			response.headers.get("x-ratelimit-limit-requests"),
			response.headers.get("x-ratelimit-limit-tokens"),
		);
		if (!response.ok) throw await rejection(response, config.key);
		const result = envelope.safeParse(await response.json().catch(() => null));
		if (!result.success)
			throw new Failure("Invalid Groq response.", undefined, true);
		return {
			requestId: safeId(response.headers.get("x-request-id"), config.key),
			finishReason: safeId(result.data.choices[0]?.finish_reason, config.key),
			text: result.data.choices[0]?.message.content ?? "",
			usage: result.data.usage,
			reasoning: result.data.usage?.completion_tokens_details?.reasoning_tokens,
		};
	} catch (error) {
		if (error instanceof Failure) throw error;
		config.signal?.throwIfAborted();
		throw new Failure(
			error instanceof Error && error.name === "TimeoutError"
				? "Groq request timed out."
				: "Cannot reach Groq. Check your network.",
			0,
			false,
			error instanceof Error && error.name === "TimeoutError"
				? "timeout"
				: "network",
		);
	}
}
