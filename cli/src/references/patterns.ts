import { digest } from "../chunks";
import type { Page } from "./parse";
import type { Item } from "./store";

const cues = {
	architecture: /architecture|component diagram|system design/,
	methodology: /methodolog|technical approach|research design/,
	limitations:
		/limitation|trade.off|strength|feasibility|challenge|weakness|viability/,
	problem: /problem|research gap|motivation/,
	objectives: /objectives?|goals?/,
	overview: /overview|introduction|abstract|summary/,
	solution: /solution|proposed|our idea|idea approach/,
	workflow: /workflow|flowchart|process flow|pipeline/,
	stack: /technolog|tech stack|tools used/,
	features: /capabilit|functionalit|key features|product features/,
	schema: /data model|database|entity relationship/,
	preprocessing: /pre.?process|data clean|feature engineering|normalization/,
	dataset: /dataset|data set|data sources|data description|what data/,
	training: /train(ing)?|model fit/,
	evaluation: /evaluation|accuracy|metrics|validation/,
	comparison: /compar|literature|related work|benchmark/,
	results: /results?|findings|visualization|impact|benefits|outcome/,
	model: /model|algorithm|classifier|neural network/,
	implementation: /implementation|deployment|prototype|demo/,
	security: /security|authentication|privacy/,
	future: /future|next steps|roadmap/,
	conclusion: /conclusion|thank you|takeaway/,
	references: /references|bibliography|citation/,
	instructions: /instructions|insert here|replace this|delete this|fill in/,
};
export type Role = keyof typeof cues | "title" | "unknown";
export type Level = "deck" | "section" | "slide" | "element";
export type Layout =
	| "heading"
	| "columns"
	| "cards"
	| "table"
	| "chart"
	| "diagram"
	| "illustration"
	| "text"
	| "unknown"
	| "sequence";
export const schema = "B-pattern-2";
const rules: Partial<Record<Role, [string, string]>> = {
	architecture: [
		"components and verified connections",
		"Group components by responsibility and label only observed connections.",
	],
	methodology: [
		"inputs, procedure and outputs",
		"Explain each transformation in order and state what it produces.",
	],
	limitations: [
		"strength and constraint",
		"Pair each supported benefit with a boundary or tradeoff.",
	],
	problem: [
		"user need and consequence",
		"Lead with the need before introducing the implementation.",
	],
	overview: [
		"purpose and capabilities",
		"Start with the purpose then group capabilities by user goal.",
	],
	results: [
		"verified finding and evaluation context",
		"Connect each result to its measurement method. Omit unsupported values.",
	],
	comparison: [
		"alternatives and comparable dimensions",
		"Use common criteria for every alternative.",
	],
	workflow: [
		"ordered actions",
		"Trace one verified path from trigger to outcome.",
	],
	title: [
		"project identity",
		"Use one concise heading and a short scope line.",
	],
	dataset: [
		"source and input characteristics",
		"Separate observed inputs from assumptions.",
	],
	stack: [
		"technology and responsibility",
		"Explain why each evidenced tool appears in the workflow.",
	],
};
export type Pattern = {
	namespace: "presentation";
	id: string;
	doc: string;
	level: Level;
	parent?: string;
	pages: number[];
	roles: Role[];
	category: string[];
	purpose: string;
	audience: string;
	layout: Layout;
	density: string;
	structure: string;
	section: string;
	previous?: Role;
	next?: Role;
	visual: "observed" | "estimated" | "unavailable";
	slots: string;
	guidance: string;
	optional: string;
	condition: string;
	confidence: "low" | "medium" | "high";
	warnings: string[];
	review: "automatic" | "reviewed" | "rejected";
	template: boolean;
	projection: string;
};
const matches = (s: string) =>
	Object.entries(cues)
		.filter(([, re]) => re.test(s))
		.map(([role]) => role as Role);
const placeholder =
	/lorem ipsum|click to (?:add|edit)|insert (?:your|text)|your (?:project|team) name|enter (?:your|title|team)|delete this|fill (?:in|out)|<[^>]{1,30}>|replace (?:this|with)|x{4,}/i;
function describe(p: Page, i: number) {
	const boxes = p.boxes.filter((b) => b.paragraphs.length);
	const parts = boxes.flatMap((b) => b.paragraphs);
	const text = parts
		.map((r) => r.text)
		.join(" ")
		.toLowerCase()
		.replace(/\s+/g, " ")
		.trim();
	const heading =
		boxes.find((b) => /^(?:ctrTitle|title)$/.test(b.kind))?.paragraphs[0]
			?.text ??
		[...parts].sort((a, b) => (b.size ?? 0) - (a.size ?? 0))[0]?.text ??
		"";
	const headline = matches(heading.toLowerCase().slice(0, 96));
	const body = matches(text);
	const words = text ? text.split(" ").length : 0;
	const roles: Role[] = !text
		? ["unknown"]
		: i === 0
			? ["title"]
			: headline.length
				? headline.slice(0, 2)
				: body.length
					? body.slice(0, 2)
					: ["unknown"];
	const images = p.boxes.filter((b) => b.kind === "image").length;
	const links = p.boxes.filter(
		(b) => b.kind === "connector" && b.links?.length === 2,
	);
	const table = p.boxes.some(
		(b) => b.kind === "table" && (b.rows ?? 0) > 1 && (b.columns ?? 0) > 1,
	);
	const chart = p.boxes.some((b) => b.kind === "chart" && b.chart);
	const frames = boxes.filter(
		(b) =>
			b.position && (b.position[2] ?? 0) > 0.15 && (b.position[2] ?? 0) < 0.51,
	);
	const split =
		!boxes.every((b) => b.kind === "text") &&
		frames.some((a) =>
			frames.some(
				(b) =>
					Math.abs((a.position?.[1] ?? 0) - (b.position?.[1] ?? 0)) < 0.08 &&
					Math.abs((a.position?.[0] ?? 0) - (b.position?.[0] ?? 0)) > 0.35,
			),
		);
	const layout: Layout = table
		? "table"
		: chart
			? "chart"
			: links.length >= 2
				? "diagram"
				: !text
					? "unknown"
					: i === 0
						? "heading"
						: split
							? frames.length >= 4
								? "cards"
								: "columns"
							: images
								? "illustration"
								: "text";
	const flags = [...p.warnings];
	if (p.warnings.some((w) => w.startsWith("PDF")) && words < 15)
		flags.push("sparse PDF text");
	if (!words)
		flags.push(images ? "flattened or image only" : "no readable text");
	if (
		/\bplaceholder\b|\bwrite (?:here|about)|\bprovide (?:your|details)|\breplace (?:with|the text)/i.test(
			text,
		) ||
		placeholder.test(text)
	)
		flags.push("placeholder");
	if (words > 100) flags.push("dense");
	if (words < 5 && i > 0) flags.push("fragment");
	if (/\d\s*%|\b(?:accuracy|precision|f1)\b/.test(text))
		flags.push("unverified metric");
	if (roles[0] === "unknown") flags.push("role uncertain");
	if (roles.includes("architecture") && !links.length)
		flags.push("image topology unavailable");
	if (!frames.length && boxes.length && !boxes.some((b) => b.position))
		flags.push("geometry unavailable");
	if (p.boxes.some((b) => b.kind === "graphicFrame"))
		flags.push("unsupported graphic");
	const structure = table
		? "header and aligned rows"
		: chart
			? "chart with caption"
			: links.length >= 2
				? "connected shapes"
				: parts.some((p) => p.bullet || p.level)
					? "heading and bullet groups"
					: boxes.length >= 3
						? "heading and supporting blocks"
						: "short heading and body";
	return {
		text,
		roles,
		body,
		layout,
		words,
		flags,
		structure,
		confidence: (!text || (!headline.length && i > 0) || words > 100
			? "low"
			: roles.length === 1
				? "high"
				: "medium") as Pattern["confidence"],
	};
}
function section(role: Role) {
	if (["title", "problem", "solution", "overview", "objectives"].includes(role))
		return "opening";
	if (["references", "limitations", "future", "conclusion"].includes(role))
		return "closing";
	if (["results", "comparison", "evaluation"].includes(role))
		return "assessment";
	return "technical";
}
export function patterns(item: Item): Pattern[] {
	const parsed = item.parsed;
	if (!parsed) return [];
	const pages = parsed.pages.map(describe),
		text = pages.map((p) => p.text).join("\n");
	const research =
		/literature|research gap|research objective|bibliography/.test(text);
	const pitch =
		/hackathon|\bsih\b|idea (?:title|approach)|team (?:name|id)|problem statement (?:id|number)/.test(
			text,
		);
	const category = [
		/machine learning|classifier|classification|training data|model training|regression/.test(
			text,
		)
			? "machine learning"
			: "",
		/frontend|front.end|user interface/.test(text) &&
		/backend|back.end|server/.test(text)
			? "full stack"
			: "",
		/api endpoint|backend service|microservice/.test(text) ? "backend" : "",
		/generative ai|large language model|\bllm\b/.test(text)
			? "generative AI"
			: "",
	].filter(Boolean);
	if (!category.length) category.push("unspecified");
	const template =
		pages.filter((p) => p.flags.includes("placeholder")).length >=
			Math.max(1, pages.length / 3) ||
		(/template|submission format/.test(text) &&
			pages.every((p) => p.words < 45));
	const reviewPDF =
		item.format === "pdf" &&
		parsed.pages.filter((p) => p.width > p.height).length < pages.length * 0.75;
	const purpose =
		!item.coverage || reviewPDF
			? "unknown"
			: pitch
				? "pitch"
				: research
					? "research"
					: /product proposal|business plan/.test(text)
						? "proposal"
						: "technical";
	const audience = /judging panel|judges/.test(text)
		? "judges"
		: /developers|engineers/.test(text)
			? "technical"
			: "unspecified";
	const seen = new Set<string>();
	for (const p of pages) {
		if (p.text && seen.has(p.text)) p.flags.push("repeated");
		seen.add(p.text);
	}
	const common: string[] = [];
	if (!template && pages.some((p) => p.flags.includes("placeholder")))
		common.push("possible incomplete template");
	if (template) common.push("template only");
	if (reviewPDF) common.push("PDF not confirmed as slides");
	if (!item.coverage) common.push("manual visual review");
	if (/template|submission format/.test(text) && !template)
		common.push("template markers");
	if (
		item.coverage &&
		pages.filter((p) => p.words >= 10).length < pages.length * 0.5
	)
		common.push("partial content");
	const result: Pattern[] = [];
	function record(level: Level, indexes: number[], parent?: string) {
		const group = pages.filter((_, i) => indexes.includes(i));
		const first = group[0];
		if (!first) throw Error("Empty presentation group");
		const roles = group
			.flatMap((p) => p.roles)
			.filter((r, i, a) => i === 0 || r !== a[i - 1]);
		const layout =
			level === "deck" || level === "section" ? "sequence" : first.layout;
		const id =
			"pattern-" + digest(JSON.stringify([schema, item.id, level, indexes]));
		const words = group.reduce((s, p) => s + p.words, 0) / group.length;
		const density =
			words > 100
				? "dense"
				: words > 45
					? "moderate"
					: words
						? "concise"
						: "empty";
		const warnings = [...common, ...(layout === "sequence" ? [] : first.flags)];
		if (level === "deck")
			for (const r of ["architecture", "methodology"] as const)
				if (!roles.includes(r)) warnings.push("missing " + r);
		const [slots, guidance] = rules[roles[0] ?? "unknown"] ?? [
			"verified topic and supporting evidence",
			"Introduce the topic and connect it to a supported example.",
		];
		const structure =
			layout === "sequence" ? roles.join(" then ") : first.structure;
		result.push({
			namespace: "presentation",
			id,
			doc: item.id,
			level,
			parent,
			pages: indexes.map((i) => i + 1),
			section: level === "deck" ? "narrative" : section(roles[0] ?? "unknown"),
			previous: pages[(indexes[0] ?? 0) - 1]?.roles[0],
			next: pages[(indexes.at(-1) ?? 0) + 1]?.roles[0],
			visual:
				layout === "unknown" || layout === "sequence"
					? "unavailable"
					: ["diagram", "table", "chart"].includes(layout)
						? "observed"
						: "estimated",
			roles,
			layout,
			density,
			category,
			purpose,
			audience,
			structure,
			slots: layout === "sequence" ? "verified narrative topics" : slots,
			guidance:
				layout === "sequence"
					? "Use the sequence as optional transitions. Preserve required roles."
					: guidance,
			optional: "short evidence caption",
			condition: template
				? "organization only"
				: layout === "diagram"
					? "requires verified edges"
					: "requires matching repository evidence",
			warnings,
			review: "automatic",
			confidence:
				layout === "sequence"
					? item.coverage === pages.length
						? "medium"
						: "low"
					: first.confidence,
			template,
			projection:
				[...new Set(group.flatMap((p) => p.body))].join(" ") || roles.join(" "),
		});
		return id;
	}
	const deck = record(
		"deck",
		pages.map((_, i) => i),
	);
	for (let i = 0; i < pages.length; ) {
		const group = section(pages[i]?.roles[0] ?? "unknown"),
			indexes: number[] = [];
		do {
			indexes.push(i++);
		} while (
			i < pages.length &&
			section(pages[i]?.roles[0] ?? "unknown") === group
		);
		const parent = record("section", indexes, deck);
		for (const n of indexes) {
			const slide = record("slide", [n], parent);
			if (
				["diagram", "table", "chart", "cards"].includes(pages[n]?.layout ?? "")
			)
				record("element", [n], slide);
		}
	}
	return result;
}
