import { z } from "zod";
import type { Chunk } from "./chunks";
import { type EvidenceGraph, relations } from "./graph";
import { HybridIndex } from "./hybrid";
import { terms } from "./retrieval";
import { operations } from "./semantic";

const id = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string().trim().min(1).max(512);
const base = {
	scope: id,
	limit: z.number().int().min(1).max(12).default(6),
	budget: z.number().int().min(1).max(4000).default(1000),
};
export const request = z.discriminatedUnion("tool", [
	z.strictObject({
		...base,
		tool: z.literal("search_code"),
		text,
		mode: z.enum(["sparse", "hybrid", "dense"]).default("sparse"),
	}),
	z.strictObject({
		...base,
		tool: z.literal("read_source_range"),
		id,
		start: z.number().int().positive(),
		end: z.number().int().positive(),
	}),
	z.strictObject({ ...base, tool: z.literal("inspect_module"), module: text }),
	z.strictObject({ ...base, tool: z.literal("find_references"), symbol: text }),
	z.strictObject({
		...base,
		tool: z.literal("follow_dependencies"),
		id,
		direction: z.enum(["in", "out", "both"]).default("both"),
		types: z.array(z.enum(relations)).max(10).optional(),
		depth: z.number().int().min(1).max(3).default(1),
		objective: text.optional(),
	}),
	z.strictObject({ ...base, tool: z.literal("inspect_routes") }),
	z.strictObject({ ...base, tool: z.literal("inspect_schema") }),
	z.strictObject({ ...base, tool: z.literal("get_repository_overview") }),
]);
export type Request = z.input<typeof request>;
const evidence = z.strictObject({
	id,
	path: z.string().max(4096),
	start: z.number().int().positive(),
	end: z.number().int().positive(),
	content: z.string().max(2400),
	tokens: z.number().int().nonnegative(),
});
export const response = z.strictObject({
	scope: id,
	tool: z.enum([
		"search_code",
		"read_source_range",
		"inspect_module",
		"find_references",
		"follow_dependencies",
		"inspect_routes",
		"inspect_schema",
		"get_repository_overview",
	]),
	results: z.array(evidence).max(12),
	tokens: z.number().int().nonnegative().max(4000),
	mode: z.enum(["sparse", "hybrid", "dense"]).optional(),
	fallback: z.string().max(256).optional(),
});
export const schemaPattern =
	/\b(?:CREATE TABLE|INSERT INTO|UPDATE \w+ SET|DELETE FROM|SELECT .+ FROM|CREATE INDEX)\b/i;
export class Registry {
	readonly engine: HybridIndex;
	constructor(
		readonly graph: EvidenceGraph,
		engine = new HybridIndex(graph.index),
	) {
		if (!engine.belongsTo(graph.index)) throw Error("Foreign index");
		this.engine = engine;
	}
	async execute(raw: unknown, signal = AbortSignal.timeout(30000)) {
		const parsed = request.safeParse(raw);
		if (!parsed.success) throw Error("Invalid investigation tool request");
		const q = parsed.data,
			g = this.graph;
		g.check(q.scope);
		const stop = AbortSignal.any([signal, AbortSignal.timeout(30000)]);
		stop.throwIfAborted();
		const all = [...g.chunks.values()];
		let list: Chunk[] = [],
			mode: "sparse" | "hybrid" | "dense" | undefined,
			fallback: string | undefined;
		switch (q.tool) {
			case "search_code": {
				const r = await this.engine.search({
					...q,
					signal: stop,
					timeoutMs: 10000,
					topK: q.limit,
				});
				mode = r.mode;
				fallback = r.fallback;
				list = r.results;
				break;
			}
			case "read_source_range": {
				const c = g.chunks.get(q.id);
				if (!c || q.start < c.start || q.end > c.end || q.start > q.end)
					throw Error("Range outside approved chunk");
				const content = c.content
					.split("\n")
					.slice(q.start - c.start, q.end - c.start + 1)
					.join("\n");
				list = [
					{
						...c,
						content,
						start: q.start,
						end: q.end,
						tokens: Math.ceil(Buffer.byteLength(content) / 3),
					},
				];
				break;
			}
			case "inspect_module":
				list = all.filter((c) => c.module === q.module);
				break;
			case "find_references":
				list = all.filter(
					(c) =>
						c.references.includes(q.symbol) ||
						c.symbol === q.symbol ||
						terms(c.content).includes(q.symbol.toLowerCase()),
				);
				break;
			case "follow_dependencies":
				list = g
					.expand(
						[q.id],
						{ scope: q.scope, text: "", budget: q.budget },
						{ ...q, perSeed: Math.min(8, q.limit) },
					)
					.map((r) => r.chunk);
				break;
			case "inspect_routes":
				list = all.filter((c) => c.type === "route");
				break;
			case "inspect_schema":
				list = all.filter((c) => schemaPattern.test(c.content));
				break;
			case "get_repository_overview":
				list = all
					.filter(
						(c) =>
							c.type === "section" ||
							c.type === "function" ||
							c.type === "route" ||
							c.type === "class" ||
							c.language === "Python",
					)
					.sort(
						(a, b) =>
							Number(b.role === "Documentation") -
							Number(a.role === "Documentation"),
					);
				break;
		}
		g.check(q.scope);
		stop.throwIfAborted();
		const results = [];
		let tokens = 0;
		for (const { id, path, start, end, content, tokens: cost } of list) {
			if (!g.chunks.has(id)) throw Error("Unapproved evidence");
			if (tokens + cost > q.budget) continue;
			results.push({ id, path, start, end, content, tokens: cost });
			tokens += cost;
			if (results.length === q.limit) break;
		}
		return response.parse({
			scope: q.scope,
			tool: q.tool,
			results,
			tokens,
			mode,
			fallback,
		});
	}
}
const noise = new Set(
	"a an and are as at be by can do does for from get how in is it of on or the this to via what where which who with".split(
		" ",
	),
);
export const keywords = (s: string) => [
	...new Set(terms(s).filter((t) => !noise.has(t) && t.length > 1)),
];
export function assess(query: string, list: Chunk[]) {
	const keys = keywords(query);
	const signals = list.map((c) => {
		const implemented =
			!/^(?:section|configuration)$/.test(c.type) &&
			!["Documentation", "Configuration", "Test"].includes(c.role) &&
			c.type !== "import";
		const concepts = operations
			.filter(([re]) => re.test(c.content))
			.map(([, s]) => s);
		const stem = (s: string) => (s.length > 4 ? s.replace(/(?:ed|s)$/, "") : s);
		const words = new Set(
			terms(
				[
					c.symbol,
					c.content.replace(/^\s*(?:\/\/|#).*$/gm, ""),
					...concepts,
				].join(" "),
			).map(stem),
		);
		const matched = keys.filter((t) => words.has(stem(t)));
		const exact =
			(keys.length === 1 && matched.length === 1) ||
			keys.some(
				(k) =>
					k === c.symbol.toLowerCase() &&
					k.length > 2 &&
					query.split(/[^\p{L}\p{N}_$]+/u).includes(c.symbol) &&
					(/(?:_|[a-z][A-Z])/.test(c.symbol) ||
						query.trim().toLowerCase() === k),
			);
		return { id: c.id, matched, implemented, exact };
	});
	const relevant = signals.filter((s) => s.matched.length);
	const supported = relevant.some(
		(s) =>
			s.implemented &&
			(s.exact ||
				(keys.length > 1 &&
					s.matched.length >= 2 &&
					s.matched.length * 3 >= keys.length * 2)),
	);
	return {
		candidates: list.length,
		relevant: relevant.length,
		status: supported ? "supported" : "insufficient",
		signals,
	};
}
