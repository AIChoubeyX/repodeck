import { digest } from "../chunks";
import { localModel, type Provider, unit } from "../embedding";
import { cosine, reciprocal } from "../hybrid";
import { bm25Term, terms } from "../retrieval";
import {
	type Layout,
	type Level,
	type Pattern,
	patterns,
	type Role,
	schema,
} from "./patterns";
import {
	cache,
	home,
	inventory,
	load,
	parserVersion,
	save,
	source,
} from "./store";
export const modes = [
	"metadata",
	"sparse",
	"dense",
	"hybrid",
	"hierarchical",
] as const;
type Representation = "projection" | "structured";
export type Search = {
	text: string;
	level: Level;
	role?: Role;
	layout?: Layout;
	category?: string;
	audience?: string;
	compact?: boolean;
	purpose?: string;
	mode?: (typeof modes)[number];
	representation?: Representation;
	limit?: number;
	parent?: string;
	reviewedOnly?: boolean;
	exclude?: string[];
};
type State = {
	namespace: "presentation";
	version: string;
	model: string;
	dimension: number;
	records: Pattern[];
	vectors: Record<string, number[]>;
};
const version = schema + "-" + parserVersion + "-mean-v1";
export function describe(p: Pattern, representation: Representation) {
	return representation === "projection"
		? p.projection
		: [
				p.purpose,
				...p.category,
				p.level,
				...new Set(p.roles),
				p.layout,
				p.structure,
				p.density,
				p.slots,
				p.guidance,
				p.condition,
			].join(" ");
}
const key = (p: Pattern, r: Representation) => digest(r + ":" + describe(p, r));
function valid(p: Pattern) {
	return (
		p.namespace === "presentation" &&
		p.review !== "rejected" &&
		p.purpose !== "unknown" &&
		(!p.template || p.level === "deck" || p.level === "section") &&
		!p.warnings.some((w) =>
			[
				"placeholder",
				"repeated",
				"no readable text",
				"flattened or image only",
				"PDF not confirmed as slides",
			].includes(w),
		) &&
		p.roles.some((r) => r !== "unknown" && r !== "instructions")
	);
}
function quality(p: Pattern) {
	return (
		(p.review === "reviewed" ? 1.15 : 1) *
		(p.template ? 0.4 : 1) *
		(p.confidence === "low" ? 0.75 : 1) *
		(p.density === "dense" ? 0.78 : 1) *
		(p.warnings.includes("fragment") ? 0.65 : 1)
	);
}
export class PresentationIndex {
	constructor(
		readonly state: State,
		private provider: Provider = localModel,
	) {
		if (
			state.namespace !== "presentation" ||
			state.version !== version ||
			state.records.some((p) => p.namespace !== "presentation")
		)
			throw Error("Invalid presentation cache");
	}
	static open(dir = home, provider: Provider = localModel) {
		const state = load<State>(dir, "index.json");
		if (!state) throw Error("Run references ingest");
		return new PresentationIndex(state, provider);
	}
	relatives(id: string) {
		const p = this.state.records.find((x) => x.id === id);
		if (!p) throw Error("Unknown pattern");
		const parent = this.state.records.find((x) => x.id === p.parent);
		return {
			parent: parent?.id,
			sequence: parent?.roles,
			children: this.state.records
				.filter((x) => x.parent === id)
				.map((x) => x.id),
		};
	}
	async search(q: Search) {
		const {
			limit = 3,
			mode = "hierarchical",
			representation = "structured",
		} = q;
		if (
			!modes.includes(mode) ||
			!Number.isInteger(limit) ||
			limit < 1 ||
			limit > 20 ||
			q.text.length > 512 ||
			!q.text.trim()
		)
			throw Error("Invalid pattern query");
		const list = this.state.records.filter(
			(p) =>
				valid(p) &&
				p.level === q.level &&
				(!q.parent || p.parent === q.parent) &&
				(!q.reviewedOnly || p.review === "reviewed") &&
				!q.exclude?.includes(p.id),
		);
		const metadata = (p: Pattern) =>
			(!q.role || p.roles.includes(q.role)) &&
			(!q.layout || p.layout === q.layout);
		const dense =
			mode === "dense" || mode === "hybrid" || mode === "hierarchical";
		if (
			dense &&
			(this.provider.model !== this.state.model ||
				this.provider.dimension !== this.state.dimension)
		)
			throw Error("Embedding version mismatch");
		if (!list.length || (mode === "hierarchical" && !list.some(metadata)))
			return [];
		const query = dense
			? unit(
					await this.provider.query(q.text, AbortSignal.timeout(30000)),
					this.provider.dimension,
				)
			: undefined;
		const words = new Set(mode === "metadata" ? [] : terms(q.text)),
			docs = list.map((p) =>
				mode === "metadata" ? [] : terms(describe(p, representation)),
			),
			avg = docs.reduce((s, x) => s + x.length, 0) / docs.length || 1;
		const df = new Map(
			[...words].map((t) => [t, docs.filter((d) => d.includes(t)).length]),
		);
		const rows = list.map((p, i) => {
			const doc = docs[i] ?? [];
			let sparse = 0;
			for (const w of words) {
				const n = doc.filter((x) => x === w).length;
				if (n)
					sparse += bm25Term(list.length, df.get(w) ?? 0, n, doc.length, avg);
			}
			const v = query ? this.state.vectors[key(p, representation)] : undefined;
			if (query && !v) throw Error("Missing pattern vector");
			const similarity =
				query && v
					? cosine(query, unit(Float32Array.from(v), this.provider.dimension))
					: 0;
			const affinity =
				1 +
				Number((q.category && p.category.includes(q.category)) || false) *
					0.25 +
				Number(q.purpose === p.purpose) * 0.25 +
				Number(q.audience === p.audience) * 0.1 +
				Number(q.compact === true && p.density === "concise") * 0.1;
			return { p, sparse, similarity, affinity, score: 0 };
		});
		const rank = (field: "sparse" | "similarity") =>
			new Map(
				rows
					.filter((r) => r[field] > 0)
					.sort((a, b) => b[field] - a[field] || a.p.id.localeCompare(b.p.id))
					.map((r, i) => [r.p.id, i + 1]),
			);
		const a = rank("sparse"),
			b = rank("similarity");
		for (const r of rows) {
			const fused = reciprocal(a.get(r.p.id)) + reciprocal(b.get(r.p.id));
			r.score =
				mode === "metadata"
					? r.affinity
					: mode === "sparse"
						? r.sparse
						: mode === "dense"
							? r.similarity
							: mode === "hybrid"
								? fused
								: fused * quality(r.p) * r.affinity;
		}
		const ordered = rows
			.filter((r) => r.score > 0 && metadata(r.p))
			.sort((a, b) => b.score - a.score || a.p.id.localeCompare(b.p.id));
		const result = [],
			seen = new Set<string>(),
			docsUsed = new Set<string>();
		for (const second of [false, true])
			for (const { p, score } of ordered) {
				if (result.length >= limit) return result;
				const signature = [
					p.roles.join(","),
					p.layout,
					p.structure,
					p.density,
				].join("|");
				if (seen.has(signature) || (!second && docsUsed.has(p.doc))) continue;
				seen.add(signature);
				docsUsed.add(p.doc);
				result.push({
					pattern: p,
					score,
					context: mode === "hierarchical" ? this.relatives(p.id) : undefined,
				});
			}
		return result;
	}
}
export async function ingest(
	dir = home,
	root = source,
	provider: Provider = localModel,
) {
	const start = performance.now();
	const { items, ...stats } = await inventory(root, dir);
	const prior = load<State>(dir, "index.json");
	const old =
		prior?.version === version &&
		prior.namespace === "presentation" &&
		prior.model === provider.model &&
		prior.dimension === provider.dimension
			? prior.vectors
			: {};
	const records = items.flatMap(patterns);
	if (records.length > 6000) throw Error("Presentation pattern cap");
	const decisions = load<Record<string, string>>(dir, "decisions.json") ?? {};
	for (const p of records) {
		const status = decisions[p.id];
		if (status === "reviewed" || status === "rejected") p.review = status;
	}
	const vectors: Record<string, number[]> = {};
	const begin = performance.now(),
		signal = AbortSignal.timeout(300000);
	let reusedVectors = 0,
		embedded = 0;
	for (const p of records.filter(valid))
		for (const r of ["projection", "structured"] as const) {
			const k = key(p, r);
			if (vectors[k]) continue;
			if (embedded + reusedVectors >= 2400) throw Error("Vector limit");
			const v = old[k];
			if (
				v &&
				v.length === provider.dimension &&
				v.every(Number.isFinite) &&
				Math.abs(v.reduce((s, x) => s + x * x, 0) - 1) < 0.001
			) {
				vectors[k] = v;
				reusedVectors++;
				continue;
			}

			vectors[k] = Array.from(
				unit(await provider.query(describe(p, r), signal), provider.dimension),
			);
			embedded++;
		}
	const embeddingMs = performance.now() - begin;
	const state: State = {
		namespace: "presentation",
		version,
		model: provider.model,
		dimension: provider.dimension,
		records,
		vectors,
	};
	cache(dir, "index.json", state);
	const summary = {
		...stats,
		reusedVectors,
		embedded,
		embeddingMs,
		documents: items.length,
		patterns: records.length,
		eligible: records.filter(valid).length,
		ms: performance.now() - start,
		peakKiB: process.resourceUsage().maxRSS,
	};
	save(
		dir,
		"inventory.json",
		JSON.stringify(
			items.map(({ parsed, ...i }) => {
				const deck = records.find((p) => p.doc === i.id && p.level === "deck");
				return {
					...i,
					category: deck?.category,
					purpose: deck?.purpose,
					template: deck?.template,
					patternStatus:
						i.status === "duplicate"
							? "duplicate"
							: deck && valid(deck)
								? "automatic"
								: "manual review",
				};
			}),
			null,
			2,
		),
	);
	save(
		dir,
		"REVIEW.md",
		[
			"# Private presentation review",
			"All references stay local. IDs below match inventory.json. Only controlled vocabulary is used for embeddings. Geometry is normalized when available. Cards and columns are estimates. No approval or external sharing is implied.",
			...items.flatMap((i) => {
				const deck = records.find((p) => p.doc === i.id && p.level === "deck");
				const pages = records.filter(
					(p) => p.doc === i.id && p.level === "slide",
				);
				return [
					"## " + i.id.slice(0, 13) + " / " + i.format,
					i.status +
						" / " +
						i.coverage +
						" of " +
						i.count +
						" pages with extractable text. " +
						(deck?.category.join(", ") ?? "unknown") +
						" / " +
						deck?.purpose +
						" / " +
						(deck?.template ? "template" : "template unconfirmed"),
					[...i.warnings, ...(deck?.warnings ?? [])].join(", "),
					deck?.structure ?? "No sequence",
					"Sanitization: controlled labels and generated guidance only. Private text and notes excluded. " +
						(i.parsed?.themes ?? 0) +
						" themes, " +
						(i.parsed?.masters ?? 0) +
						" masters. " +
						(i.parsed?.pages.filter((p) => p.layout).length ?? 0) +
						" layout links.",
					...records
						.filter((p) => p.doc === i.id && p.level === "element")
						.map(
							(p) =>
								"Element on page " +
								p.pages[0] +
								" | " +
								p.layout +
								" | " +
								p.visual +
								" | " +
								p.condition,
						),
					...pages.map((p) => {
						const page = i.parsed?.pages[(p.pages[0] ?? 1) - 1];
						return (
							"- Page " +
							p.pages[0] +
							" (" +
							page?.boxes.length +
							" objects, " +
							page?.boxes.filter((b) => b.position).length +
							" positioned) -> " +
							p.roles.join(" / ") +
							" | " +
							p.layout +
							" | " +
							p.structure +
							" | " +
							p.density +
							" | " +
							p.confidence +
							" | " +
							p.review +
							" | " +
							(valid(p) ? p.guidance : "excluded") +
							" | " +
							p.warnings.join(", ")
						);
					}),
				];
			}),
		].join("\n\n"),
	);
	save(dir, "last-ingest.json", summary);
	return summary;
}
export function review(
	id: string,
	status: "reviewed" | "rejected" | "automatic",
	dir = home,
) {
	const index = PresentationIndex.open(dir);
	if (
		!index.state.records.some((p) => p.id === id) ||
		!["reviewed", "rejected", "automatic"].includes(status)
	)
		throw Error("Unknown review");
	const decisions = load<Record<string, string>>(dir, "decisions.json") ?? {};
	cache(dir, "decisions.json", { ...decisions, [id]: status });
}
