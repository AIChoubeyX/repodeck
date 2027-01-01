import { realpathSync } from "node:fs";
import { posix, resolve } from "node:path";
import { type Chunk, digest, partition } from "./chunks";
import { sensitive, suspicious } from "./filter";
import { scan } from "./scan";
import { publicPath } from "./selection";

export const limits = {
	files: 2000,
	entries: 30000,
	bytes: 8 * 1024 * 1024,
	memory: 128 * 1024 * 1024,
	ms: 15000,
	chunks: 12000,
};
export function bm25Term(
	total: number,
	df: number,
	freq: number,
	length: number,
	average: number,
) {
	const idf = Math.log(1 + (total - df + 0.5) / (df + 0.5));
	return (idf * freq * 2.2) / (freq + 1.2 * (0.25 + (0.75 * length) / average));
}
export function terms(text: string) {
	const list: string[] = [];
	for (const [raw] of text.matchAll(/[\p{L}\p{N}_]+/gu)) {
		const exact = raw.toLowerCase();
		list.push(exact);
		const parts = raw
			.replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
			.replace(/([a-z0-9])([A-Z])/g, "$1 $2")
			.toLowerCase()
			.split(/[_ ]+/)
			.filter(Boolean);
		if (parts.length > 1) list.push(...parts);
	}
	return list;
}
const weights = { source: 1, path: 1, symbol: 1, documentation: 1, role: 1 };
type Fields = typeof weights;
export type Query = {
	scope: string;
	text: string;
	topK?: number;
	fileTypes?: string[];
	modules?: string[];
	symbols?: string[];
	budget?: number;
	weights?: Partial<Fields>;
};
type FileRecord = ReturnType<typeof partition> & {
	size: number;
	hash: string;
	reason: string;
	security: "local-only";
};
function frequencies(c: Chunk) {
	const tf = new Map<string, Partial<Fields>>();
	function add(key: keyof Fields, s: string) {
		for (const t of terms(s)) {
			const row = tf.get(t) ?? {};
			row[key] = (row[key] ?? 0) + 1;
			tf.set(t, row);
		}
	}
	add(c.role === "Documentation" ? "documentation" : "source", c.content);
	add("path", c.path);
	add("role", c.role);
	add("symbol", c.symbol);
	return tf;
}
const invalid = (s: string) =>
	suspicious.test(s) ||
	/gsk_[\w-]{12,}|(?:^|[^\w])(?:accessToken|authToken|passphrase|sessionCookie|connectionString)["']?\s*[:=]\s*\S/i.test(
		s,
	);
export function eligible(chunk: Chunk, q: Query) {
	return (
		(!q.modules || q.modules.includes(chunk.module)) &&
		(!q.fileTypes || q.fileTypes.includes(chunk.fileType)) &&
		(!q.symbols || q.symbols.includes(chunk.symbol))
	);
}
export class RepositoryIndex {
	generation = 0;
	readonly scope: string;
	readonly root: string;
	private cache = new Map<string, FileRecord>();
	private docs: {
		chunk: Chunk;
		tf: ReturnType<typeof frequencies>;
		length: number;
	}[] = [];
	private df = new Map<string, number>();
	private average = 1;
	constructor(root: string) {
		this.root = resolve(root);
		this.scope = digest(this.root);
	}
	clear() {
		this.generation++;
		this.cache.clear();
		this.docs = [];
		this.df.clear();
		this.average = 1;
	}
	refresh(
		options: Partial<typeof limits> = {},
		include?: (path: string, directory: boolean) => boolean,
	) {
		this.generation++;
		const cap = { ...limits };
		for (const key of Object.keys(cap) as (keyof typeof limits)[]) {
			const value = options[key];
			if (value !== undefined) {
				if (!Number.isSafeInteger(value) || value < 1)
					throw Error("Invalid limit");
				cap[key] = Math.min(cap[key], value);
			}
		}
		const old = this.cache;
		this.cache = new Map();
		this.docs = [];
		this.df.clear();
		const begin = performance.now(),
			heap = process.memoryUsage().heapUsed;
		let peak = 0,
			count = 0,
			entries = 0,
			bytes = 0,
			reused = 0,
			total = 0,
			indexBytes = 0;
		const exclusions: { path: string; reason: string }[] = [],
			partial = new Set<string>();
		function stopped() {
			peak = Math.max(peak, process.memoryUsage().heapUsed - heap);
			if (peak >= cap.memory || indexBytes > cap.memory) partial.add("memory");
			if (performance.now() - begin >= cap.ms) partial.add("duration");
			return partial.size > 0;
		}
		const exclude = (path: string, reason: string) =>
			exclusions.push({
				path:
					!publicPath(path) ||
					reason === "private" ||
					invalid(path) ||
					path.split("/").some((p) => sensitive.test(p)) ||
					reason === "ignored"
						? "[redacted]"
						: path,
				reason,
			});
		try {
			const real = resolve(realpathSync(this.root));
			if (
				process.platform === "win32"
					? real.toLowerCase() !== this.root.toLowerCase()
					: real !== this.root
			)
				throw Error("Indirect root");
			const report = scan(
				this.root,
				{},
				{
					exclude,
					local: {
						include,
						stop: (phase, size) => {
							if (phase === "walk") {
								entries += size;
								if (entries > cap.entries) partial.add("entries");
							} else {
								if (++count > cap.files) partial.add("files");
								if (bytes + size > cap.bytes) partial.add("bytes");
								else bytes += size;
							}
							return stopped();
						},
						accept: (path, content, size, input) => {
							if (
								invalid(path) ||
								invalid(content) ||
								invalid(input.toString())
							) {
								exclude(path, "possibleSecret");
								return;
							}
							if (
								!publicPath(path) ||
								path.startsWith(".repodeck-local/") ||
								/\p{Cc}/u.test(path)
							) {
								exclude(path, "private");
								return;
							}
							const hash = digest(input),
								cached = old.get(path);
							let file: FileRecord;
							try {
								if (cached?.hash === hash) {
									file = cached;
									reused++;
								} else
									file = {
										...partition(path, content),
										hash,
										size,
										reason: "eligible scanner input",
										security: "local-only",
									};
							} catch {
								exclude(path, "parseFailure");
								return;
							}
							if (
								[
									...file.imports,
									...file.exports,
									...file.routes,
									...file.bindings.flatMap((b) => [b.local, b.remote]),
								].some(invalid)
							) {
								exclude(path, "possibleSecret");
								return;
							}
							if (this.docs.length + file.chunks.length > cap.chunks)
								partial.add("chunks");
							if (partial.size) {
								exclude(path, "resourceLimit");
								return;
							}
							const sizeEstimate =
								Buffer.byteLength(JSON.stringify({ ...file, chunks: [] })) +
								file.chunks.reduce(
									(bytes, c) =>
										bytes + Buffer.byteLength(JSON.stringify(c)) + 1,
									0,
								) -
								(file.chunks.length ? 1 : 0);
							indexBytes += sizeEstimate;
							if (stopped()) {
								indexBytes -= sizeEstimate;
								exclude(path, "resourceLimit");
								return;
							}
							this.cache.set(path, file);
							for (const chunk of file.chunks) {
								const tf = frequencies(chunk);
								let length = 0;
								for (const [t, f] of tf) {
									this.df.set(t, (this.df.get(t) ?? 0) + 1);
									length += Object.values(f).reduce((a, b) => a + b, 0);
								}
								total += length;
								this.docs.push({ chunk, tf, length });
							}
						},
					},
				},
			);
			this.average = total / this.docs.length || 1;
			const files = [...this.cache.values()].map(({ chunks, ...f }) => ({
				...structuredClone(f),
				chunkIds: chunks.map((c) => c.id),
				links: f.imports.map((spec) => {
					const key = posix.join(posix.dirname(f.path), spec);
					const choices = spec.startsWith(".")
						? [
								key,
								...[".ts", ".tsx", ".js", ".jsx", "/index.ts", "/index.js"].map(
									(ext) => key + ext,
								),
							].filter((p) => this.cache.has(p))
						: [];
					const target = choices.length === 1 ? choices[0] : null;
					const dest = target ? this.cache.get(target) : undefined;
					return {
						spec,
						target,
						bindings: f.bindings
							.filter((b) => b.spec === spec)
							.map((b) => ({
								...b,
								verifiedExport: dest?.exports.includes(b.remote) ?? false,
							})),
					};
				}),
			}));
			stopped();
			for (const e of exclusions)
				if (
					[
						"fileSize",
						"unreadable",
						"parseFailure",
						"invalidNotebook",
					].includes(e.reason)
				)
					partial.add(e.reason);
			if (report.warnings.some((w) => w.includes("unreadable")))
				partial.add("unreadable");
			return {
				scope: this.scope,
				partial: [...partial],
				files,
				exclusions,
				skippedLinks: report.statistics.skippedLinks,
				skippedDirectories: report.statistics.skippedDirectories,
				reused,
				indexBytes,
				heapGrowth: peak,
				ms: performance.now() - begin,
				chunks: this.docs.length,
			};
		} catch {
			this.clear();
			throw Error("Cannot safely index repository");
		}
	}
	chunks() {
		return this.docs.map((d) => structuredClone(d.chunk));
	}
	search(q: Query) {
		const begin = performance.now(),
			k = q.topK ?? 10,
			w = { ...weights, ...q.weights };
		let budget = q.budget ?? 4000;
		if (
			q.scope !== this.scope ||
			q.text.length > 512 ||
			!Number.isSafeInteger(k) ||
			k < 1 ||
			k > 100 ||
			!Number.isSafeInteger(budget) ||
			budget < 0 ||
			Object.values(w).some((n) => !Number.isFinite(n) || n < 0 || n > 10)
		)
			throw Error("Invalid retrieval request");
		const query = new Set(terms(q.text));
		const candidates = [];
		for (const { chunk, tf, length } of this.docs) {
			if (!eligible(chunk, q)) continue;
			const matched: string[] = [];
			let score = 0;
			for (const t of query) {
				const fields = tf.get(t);
				if (!fields) continue;
				let freq = 0;
				for (const key of Object.keys(fields) as (keyof Fields)[])
					freq += (fields[key] ?? 0) * w[key];
				if (!freq) continue;
				const df = this.df.get(t) ?? 0;
				score += bm25Term(this.docs.length, df, freq, length, this.average);
				matched.push(t);
			}
			if (score > 0) candidates.push({ chunk, score, matched });
		}
		candidates.sort(
			(a, b) => b.score - a.score || a.chunk.id.localeCompare(b.chunk.id, "en"),
		);
		const results = [];
		for (const { chunk, score, matched } of candidates) {
			if (chunk.tokens > budget) continue;
			budget -= chunk.tokens;
			results.push({
				...structuredClone(chunk),
				rank: results.length + 1,
				method: "BM25" as const,
				score,
				matched,
			});
			if (results.length >= k) break;
		}
		return { results, ms: performance.now() - begin };
	}
}
