import { type Chunk, digest } from "./chunks";
import { localModel, type Provider, unit } from "./embedding";
import { eligible, type Query, type RepositoryIndex, terms } from "./retrieval";
import { Vectors } from "./vectors";

type Mode = "dense" | "sparse" | "hybrid";
export type Options = Query & {
	maxNew?: number;
	priority?: (chunk: Chunk) => number;
	progress?: (indexed: number, total: number) => void;
	mode: Mode;
	representation?: "source" | "metadata";
	candidates?: number;
	smoothing?: number;
	signal?: AbortSignal;
	timeoutMs?: number;
};
type Candidate = Chunk & {
	method: string;
	contributions?: {
		sparse?: number;
		dense?: number;
		bm25: number;
		semantic: number;
	};
	score: number;
	rank: number;
};
type Entry = { key: string; rows: Float32Array[]; checksum: string };
const checksum = (rows: Float32Array[]) =>
	digest(
		rows
			.map((r) => digest(Buffer.from(r.buffer, r.byteOffset, r.byteLength)))
			.join(""),
	);
export function cosine(a: Float32Array, b: Float32Array) {
	if (a.length !== b.length) throw Error("Embedding dimension mismatch");
	let sum = 0;
	for (let i = 0; i < a.length; i++) sum += (a[i] as number) * (b[i] as number);
	return Math.min(1, Math.max(-1, sum));
}
function order(
	a: { id: string; score: number },
	b: { id: string; score: number },
) {
	return b.score - a.score || a.id.localeCompare(b.id, "en");
}
export function reciprocal(rank: number | undefined, k = 60) {
	return rank ? 1 / (k + rank) : 0;
}
export function fuse(sparse: Candidate[], dense: Candidate[], k = 60) {
	const union = new Map<
		string,
		{ chunk: Candidate; sparse?: number; dense?: number }
	>();
	for (const [method, list] of [
		["sparse", sparse],
		["dense", dense],
	] as const) {
		for (const chunk of list) {
			const row = union.get(chunk.id) ?? { chunk };
			row[method] ??= chunk.rank;
			union.set(chunk.id, row);
		}
	}
	return Array.from(union.values(), ({ chunk, sparse, dense }) => {
		const bm25 = reciprocal(sparse, k),
			semantic = reciprocal(dense, k);
		return {
			...chunk,
			method: "RRF",
			score: bm25 + semantic,
			contributions: { sparse, dense, bm25, semantic },
		};
	}).sort(order);
}
function format(c: Chunk, representation: string) {
	if (representation === "source") return c.content;
	return (
		[c.path, c.module, c.role, c.type, c.parent, c.symbol]
			.filter(Boolean)
			.join(" ")
			.slice(0, 512) +
		"\n" +
		c.content
	);
}
const maxBytes = 48 * 1024 * 1024;
export class HybridIndex {
	readonly disk?: Vectors;
	private tail = Promise.resolve();
	private cache = new Map<string, Entry>();
	constructor(
		private index: RepositoryIndex,
		private provider: Provider = localModel,
		directory?: string,
	) {
		if (directory)
			this.disk = new Vectors(directory, index.scope, provider.dimension);
	}
	belongsTo(index: RepositoryIndex) {
		return this.index === index;
	}
	clear() {
		this.cache.clear();
	}
	async *progressive(q: Options) {
		const generation = this.index.generation;
		yield await this.search({ ...q, mode: "sparse" });
		if (generation !== this.index.generation) throw Error("Index refreshed");
		if (q.mode !== "sparse") yield await this.search(q);
	}
	async search(q: Options) {
		if (q.mode === "sparse") return this.retrieve(q);
		const result = this.tail.then(() => this.retrieve(q));
		this.tail = result.then(
			() => {},
			() => {},
		);
		return result;
	}
	private async retrieve(q: Options) {
		const started = performance.now(),
			count = q.candidates ?? 40,
			k = q.smoothing ?? 60,
			top = q.topK ?? 10,
			timeout = q.timeoutMs ?? 300000;
		if (
			!["dense", "hybrid", "sparse"].includes(q.mode) ||
			![count, k, top, timeout].every(
				(n) => Number.isSafeInteger(n) && n >= 1,
			) ||
			(q.maxNew !== undefined &&
				(!Number.isInteger(q.maxNew) || q.maxNew < 0 || q.maxNew > 12000)) ||
			count > 100 ||
			top > 100 ||
			timeout > 600000 ||
			!Number.isSafeInteger(q.budget ?? 4000) ||
			(q.budget ?? 4000) < 0
		)
			throw Error("Invalid search settings");
		q.signal?.throwIfAborted();
		if (q.scope !== this.index.scope || q.text.length > 512)
			throw Error("Invalid retrieval request");
		const sparse =
			q.mode === "hybrid"
				? this.index.search({
						...q,
						topK: count,
						budget: Number.MAX_SAFE_INTEGER,
					}).results
				: [];
		const finish = (mode: Mode, list: Candidate[], fallback?: string) => {
			let budget = q.budget ?? 4000;
			const results = [];
			for (const item of list) {
				if (item.tokens > budget) continue;
				budget -= item.tokens;
				results.push({ ...item, rank: results.length + 1 });
				if (results.length === top) break;
			}
			return {
				requested: q.mode,
				mode,
				fallback,
				results,
				ms: performance.now() - started,
			};
		};
		const baseline = (reason?: string) => ({
			...finish("sparse", this.index.search(q).results, reason),
			stats: undefined,
		});
		if (q.mode === "sparse") return baseline();
		if (!terms(q.text).length) return baseline("Empty query");
		const signal = AbortSignal.timeout(timeout);
		const cancel = q.signal ? AbortSignal.any([signal, q.signal]) : signal;
		const { model, dimension } = this.provider,
			representation = q.representation ?? "metadata",
			generation = this.index.generation;
		const config = [
			this.index.scope,
			model,
			dimension,
			representation,
			"format-v1",
		];
		let phase = "embedding generation";
		try {
			const chunks = this.index.chunks();
			if (q.priority || q.maxNew !== undefined) {
				const ranks = new Map(sparse.map((c, i) => [c.id, 100 - i]));
				const score = (c: Chunk) =>
					(ranks.get(c.id) ?? 0) + (q.priority?.(c) ?? 0);
				chunks.sort((a, b) => score(b) - score(a));
			}
			if (!chunks.length) {
				this.clear();
				return baseline("No approved evidence");
			}
			let readMs = 0,
				writeMs = 0;
			q.progress?.(0, chunks.length);
			const next = new Map<string, Entry>();
			const vectors = new Map<string, Float32Array[]>();
			let bytes = 0,
				hits = 0;
			const begin = performance.now();
			for (const chunk of chunks) {
				cancel.throwIfAborted();
				const input = format(chunk, representation);
				const key = digest(
					JSON.stringify([...config, chunk.hash, digest(input)]),
				);
				const read = performance.now();
				let entry = next.get(key) ?? this.cache.get(key);
				const saved = !entry && this.disk?.get(key);
				if (saved) entry = { key, rows: saved, checksum: checksum(saved) };
				if (
					entry &&
					entry.key === key &&
					entry.rows.length &&
					entry.rows.every((r) => r.length === dimension) &&
					checksum(entry.rows) === entry.checksum
				) {
					hits++;
					readMs += performance.now() - read;
				} else {
					readMs += performance.now() - read;
					if (q.maxNew !== undefined && vectors.size - hits >= q.maxNew)
						continue;
					const rows = (await this.provider.embed(input, cancel)).map((v) =>
						unit(v, dimension),
					);
					if (!rows.length || rows.length > 32)
						throw Error("Invalid window count");
					const stamp = performance.now();
					entry = { key, rows, checksum: checksum(rows) };
					cancel.throwIfAborted();
					if (generation !== this.index.generation)
						throw Error("Changed index");
					this.disk?.put(key, rows);
					writeMs += performance.now() - stamp;
				}
				bytes += entry.rows.length * dimension * 4;
				if (bytes > maxBytes) return baseline("Vector memory limit");
				const write = performance.now();
				next.set(key, entry);
				vectors.set(chunk.id, entry.rows);
				writeMs += performance.now() - write;
				q.progress?.(vectors.size, chunks.length);
				// Associate by input hash so shifted source ranges can reuse vectors.
			}
			const indexingMs = performance.now() - begin;
			if (!vectors.size) return baseline("No cached vectors");
			phase = "query embedding";
			cancel.throwIfAborted();
			const query = unit(await this.provider.query(q.text, cancel), dimension);
			cancel.throwIfAborted();
			if (
				this.index.generation !== generation ||
				model !== this.provider.model ||
				dimension !== this.provider.dimension
			)
				throw Error("Changed index");
			this.cache = next;
			const scan = performance.now();
			const dense = [];
			for (const chunk of chunks) {
				if (!eligible(chunk, q)) continue;
				const rows = vectors.get(chunk.id);
				if (!rows) continue;
				const score = Math.max(...rows.map((v) => cosine(query, v)));
				if (score > 0)
					dense.push({ ...chunk, method: "cosine", score, rank: 0 });
			}
			dense.sort(order).splice(count);
			dense.forEach((c, i) => {
				c.rank = i + 1;
			});
			const scanMs = performance.now() - scan;
			const list = q.mode === "dense" ? dense : fuse(sparse, dense, k);
			return {
				...finish(q.mode, list),
				stats: {
					model,
					dimension,
					representation,
					hits,
					misses: vectors.size - hits,
					covered: vectors.size,
					total: chunks.length,
					bytes,
					indexingMs,
					readMs,
					writeMs,
					scanMs,
					queryMs: performance.now() - begin - indexingMs,
					rss: process.memoryUsage().rss,
					initMs: this.provider === localModel ? localModel.initMs : undefined,
				},
			};
		} catch {
			q.signal?.throwIfAborted();
			return baseline(
				signal.aborted
					? "Embedding timeout"
					: "Failed " +
							phase +
							". Check pinned model files, runtime, vector dimensions and available memory.",
			);
		}
	}
}
