import { readFileSync, statSync } from "node:fs";
import { resolve } from "node:path";
import { digest } from "./chunks";

export interface Provider {
	readonly model: string;
	readonly dimension: number;
	embed(text: string, signal: AbortSignal): Promise<Float32Array[]>;
	query(text: string, signal: AbortSignal): Promise<Float32Array>;
}
export function unit(v: Float32Array, d: number) {
	if (v.length !== d || d < 1 || d > 4096)
		throw Error("Embedding dimension mismatch");
	let n = 0;
	for (const x of v) n += x * x;
	if (!Number.isFinite(n) || !n) throw Error("Invalid embedding");
	return v.map((x) => x / Math.sqrt(n));
}
const files = [
	[
		"tokenizer.json",
		"da0e79933b9ed51798a3ae27893d3c5fa4a201126cef75586296df9b4d2c62a0",
	],
	[
		"tokenizer_config.json",
		"9261e7d79b44c8195c1cada2b453e55b00aeb81e907a6664974b4d7776172ab3",
	],
	[
		"model_quantized.onnx",
		"afdb6f1a0e45b715d0bb9b11772f032c399babd23bfc31fed1c170afc848bdb1",
	],
] as const;
async function initialize(dir: string) {
	const ort = await import("onnxruntime-web");
	const { Tokenizer } = await import("@huggingface/tokenizers");
	function read(i: number) {
		const [name, hash] = files[i] as (typeof files)[number];
		const path = resolve(dir, name);
		if (statSync(path).size > 24000000) throw Error();
		const bytes = readFileSync(path);
		if (digest(bytes) !== hash) throw Error();
		return bytes;
	}
	const tokenizer = new Tokenizer(
		{ ...JSON.parse(read(0).toString()), truncation: null, padding: null },
		JSON.parse(read(1).toString()),
	);
	ort.env.wasm.numThreads = 1;
	const session = await ort.InferenceSession.create(read(2), {
		executionProviders: ["wasm"],
	});
	return { session, ort, tokenizer };
}
export class MiniLM implements Provider {
	readonly model =
		"Xenova/all-MiniLM-L6-v2@751bff37182d3f1213fa05d7196b954e230abad9/q8-wasm-1.22-tokenizers0.1.3-mean256-v1";
	readonly dimension = 384;
	private ready?: ReturnType<typeof initialize>;
	private busy = false;
	initMs = 0;
	windows = 0;
	readonly profile = {
		tokenizeMs: 0,
		inferenceMs: 0,
		characters: 0,
		pieces: 0,
		batches: 0,
	};
	constructor(
		private dir = resolve(__dirname, "../../.repodeck-local/v3/stage2/model"),
	) {}
	async init() {
		if (!this.ready) {
			const start = performance.now();
			this.ready = initialize(this.dir)
				.then((r) => {
					this.initMs = performance.now() - start;
					return r;
				})
				.catch(() => {
					this.ready = undefined;
					throw Error(
						"Local model unavailable. Check runtime, RAM and pinned files",
					);
				});
		}
		await this.ready;
	}
	async batch(texts: string[], signal = AbortSignal.timeout(30000)) {
		if (this.busy || !texts.length || texts.length > 16)
			throw Error("Embedding capacity exceeded");
		this.busy = true;
		this.profile.batches++;
		try {
			signal.throwIfAborted();
			await this.init();
			const runtime = await this.ready;
			if (!runtime) throw Error("Model unavailable");
			const { ort, session, tokenizer } = runtime;
			const batch: Float32Array[][] = [];
			for (const text of texts) {
				if (!text.trim() || text.length > 8192)
					throw Error("Invalid embedding input length");
				const tokenize = performance.now();
				const ids = tokenizer.encode(text, { add_special_tokens: false }).ids;
				this.profile.tokenizeMs += performance.now() - tokenize;
				this.profile.characters += text.length;
				this.profile.pieces += ids.length;
				if (!ids.length || ids.length > 8128)
					throw Error("Invalid token count");
				const rows: Float32Array[] = [];
				for (let i = 0; i < ids.length; i += 254) {
					await new Promise<void>((done) => setImmediate(done));
					signal.throwIfAborted();
					const input = [101, ...ids.slice(i, i + 254), 102],
						n = input.length;
					const tensor = (a: number[]) =>
						new ort.Tensor(
							"int64",
							BigInt64Array.from(a.map((x) => BigInt(x))),
							[1, n],
						);
					const inference = performance.now();
					const out = await session.run({
						input_ids: tensor(input),
						attention_mask: tensor(input.map(() => 1)),
						token_type_ids: tensor(input.map(() => 0)),
					});
					this.profile.inferenceMs += performance.now() - inference;
					const data = out.last_hidden_state?.data;
					if (!(data instanceof Float32Array) || data.length !== 384 * n)
						throw Error("Invalid model output");
					const v = new Float32Array(384);
					for (let j = 0; j < 384; j++) {
						let sum = 0;
						for (let k = j; k < data.length; k += 384) sum += data[k] as number;
						v[j] = sum / n;
					}
					rows.push(unit(v, 384));
					this.windows++;
				}
				batch.push(rows);
			}
			signal.throwIfAborted();
			return batch;
		} finally {
			this.busy = false;
		}
	}
	async embed(text: string, signal = AbortSignal.timeout(30000)) {
		return (await this.batch([text], signal))[0] as Float32Array[];
	}
	async query(text: string, signal = AbortSignal.timeout(30000)) {
		const rows = await this.embed(text, signal);
		const sum = new Float32Array(384);
		for (const row of rows)
			row.forEach((x, i) => {
				sum[i] = (sum[i] ?? 0) + x;
			});
		return unit(sum, 384);
	}
}
export const localModel = new MiniLM();
