import { lstatSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parseEnv } from "node:util";
import { z } from "zod";
import { Problem } from "./context";
import type { request } from "./prompts";
export function settings(env = process.env) {
	const path = resolve(__dirname, "../../../.env");
	let local: NodeJS.ProcessEnv = {};
	if (lstatSync(path, { throwIfNoEntry: false })?.isFile())
		local = parseEnv(readFileSync(path, "utf8"));
	const model = env.GROQ_MODEL ?? local.GROQ_MODEL ?? "openai/gpt-oss-20b";
	const key = (env.GROQ_API_KEY ?? local.GROQ_API_KEY ?? "").trim();
	if (!["openai/gpt-oss-20b", "openai/gpt-oss-120b"].includes(model))
		throw new Problem(
			"Set GROQ_MODEL to openai/gpt-oss-20b or openai/gpt-oss-120b in RepoDeck's root .env.",
		);
	return { model, key };
}
export type Config = ReturnType<typeof settings>;
export function requireKey(config: Config) {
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
	) {
		super(message);
	}
}
const envelope = z.object({
	choices: z.array(
		z.object({ message: z.object({ content: z.string().nullable() }) }),
	),
	usage: z
		.object({
			prompt_tokens: z.number().int().nonnegative(),
			completion_tokens: z.number().int().nonnegative(),
		})
		.nullish(),
});
export async function send(
	config: Config,
	body: ReturnType<typeof request>,
	max: number,
) {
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
				signal: AbortSignal.timeout(60000),
				body: JSON.stringify({
					...body,
					model: config.model,
					max_completion_tokens: max,
					reasoning_effort: "low",
				}),
			},
		);
		const status = response.status;
		if (status === 401 || status === 403)
			throw new Failure("Check your Groq API key and model permissions.");
		if (status === 429 || status >= 500 || status === 408) {
			const retry = response.headers.get("retry-after") ?? "0";
			const ms = Number.isFinite(Number(retry))
				? Number(retry) * 1000
				: Date.parse(retry) - Date.now();
			throw new Failure(
				status === 429
					? "Groq rate limit reached. Try later."
					: "Groq temporarily unavailable. Try later.",
				Math.max(0, ms || 0),
			);
		}
		if (!response.ok) {
			const error = await response.json().catch(() => null);
			if (error?.error?.code === "json_validate_failed")
				throw new Failure("Groq rejected the generated JSON.", undefined, true);
			if (status === 413 || error?.error?.code === "context_length_exceeded")
				throw new Failure("Reduce --max-input or --max-output.");
			throw new Failure(
				"Groq rejected the request. Check model access, structured output support and token limits.",
			);
		}
		const result = envelope.safeParse(await response.json().catch(() => null));
		if (!result.success)
			throw new Failure("Invalid Groq response.", undefined, true);
		return {
			text: result.data.choices[0]?.message.content ?? "",
			usage: result.data.usage,
		};
	} catch (error) {
		if (error instanceof Failure) throw error;
		throw new Failure(
			error instanceof Error && error.name === "TimeoutError"
				? "Groq request timed out."
				: "Cannot reach Groq. Check your network.",
			0,
		);
	}
}
