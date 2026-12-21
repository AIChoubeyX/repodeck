import { createHash } from "node:crypto";
import { analyzer } from "../analyze";
import { classify, sensitive, skipDir, suspicious } from "../filter";
import type { Report } from "../report";
import { Problem } from "./problem";
import { cost, defaultMargin, plannedCost, request } from "./prompts";
import type { Chunk } from "./schema";
export const defaults = {
	maxInput: 4500,
	tokenMargin: defaultMargin,
	maxOutput: 3200,
	maxBatches: 4,
	maxRequests: 8,
	maxTotal: 30000,
};
export type Limits = typeof defaults & { maxTotalOutput?: number };

export { Problem };
export function unsafe(text: string, key: string) {
	return (
		suspicious.test(text) ||
		/gsk_[\w-]{8,}/i.test(text) ||
		Boolean(key && text.includes(key))
	);
}
export function prepare(
	report: Report,
	limits: Limits,
	key: string | string[] = "",
	localOnly = false,
) {
	const keys = Array.isArray(key) ? key : [key];
	const { maxInput, maxOutput, maxTotal, maxRequests, maxBatches } = limits;
	if (maxInput + maxOutput > 131072 || maxOutput > 65536)
		throw new Problem("Reduce input or output to fit the model window.");
	const paths = new Set<string>();
	const files = report.selectedFiles
		.flatMap(({ path, content }) => {
			const parts = path.split("/");
			const item = classify(path);
			if (
				!item ||
				path.length > 512 ||
				/[:\\\p{Cc}\p{Cf}]/u.test(path) ||
				parts.some(
					(p) =>
						!p ||
						p === "." ||
						p === ".." ||
						sensitive.test(p) ||
						skipDir.test(p),
				) ||
				unsafe(path, "") ||
				unsafe(content, "") ||
				keys.some((k) => k && (path.includes(k) || content.includes(k))) ||
				/AIza[\w-]{25,}/.test(path + content) ||
				content.includes("\0") ||
				!content.trim() ||
				(/"schemaVersion"/.test(content) &&
					/"(?:selectedFiles|analysisMetadata)"/.test(content))
			)
				return [];
			if (paths.has(path))
				throw new Problem(
					"Duplicate source paths in report. Regenerate with scan.",
				);
			paths.add(path);
			return [{ ...item, lines: content.replace(/\r\n?/g, "\n").split("\n") }];
		})
		.sort(
			(a, b) => a.priority - b.priority || a.path.localeCompare(b.path, "en"),
		);
	const filtered = report.selectedFiles.length - files.length;
	const lengths = new Map(files.map((f) => [f.path, f.lines.length]));
	const fingerprint = createHash("sha256")
		.update(
			JSON.stringify(
				files
					.map((f) => [
						f.path,
						createHash("sha256").update(f.lines.join("\n")).digest("hex"),
					])
					.sort(([a], [b]) => (a ?? "").localeCompare(b ?? "", "en")),
			),
		)
		.digest("hex");
	const seen = new Set<string>();
	const unique = files.filter((f) => {
		const text = f.lines.join("\n");
		if (seen.has(text)) return false;
		seen.add(text);
		return true;
	});
	const make = (
		f: (typeof files)[number],
		start: number,
		end: number,
	): Chunk => {
		const content = f.lines.slice(start, end).join("\n");
		const facts: Report = {
			...report,
			warnings: [],
			frameworks: [],
			dependencies: [],
		};
		const detector = analyzer(facts);
		detector.inspect(f.path, content);
		detector.finish();
		return {
			path: f.path,
			reason: f.reason,
			language: f.language,
			startLine: start + 1,
			endLine: end,
			content,
			...(facts.frameworks.length ? { frameworkHints: facts.frameworks } : {}),
		};
	};
	const all = unique.map((f) => make(f, 0, f.lines.length));
	if (!all.length)
		throw new Problem(
			"No safe source context. Check the scan or imported report.",
		);
	const cap = Math.min(maxInput, maxTotal);
	const direct =
		localOnly ||
		(all.reduce((n, c) => n + c.content.length, 0) < cap * 12 &&
			plannedCost("direct", all, limits.tokenMargin) <= cap);
	const batches: Chunk[][] = [];
	if (direct) batches.push(all);
	else {
		// Reserve a full synthesis call. With one call left, send a prioritized direct subset.
		const multi = maxRequests > 1 && maxTotal >= 2 * maxInput;
		const stage = multi ? "batch" : "direct";
		const count = multi
			? Math.min(
					maxBatches,
					maxRequests - 1,
					Math.floor(maxTotal / maxInput) - 1,
				)
			: 1;
		if (
			plannedCost(stage, [], limits.tokenMargin) >= cap ||
			(multi && plannedCost("aggregate", [], limits.tokenMargin) >= cap)
		)
			throw new Problem(
				"Increase --max-input or --max-total to fit analysis instructions.",
			);
		let current: Chunk[] = [];
		// Give other high-priority modules a turn before continuing a large file.
		const queue = unique.map((file) => ({ file, offset: 0 }));
		outer: for (const { file: f, offset } of queue) {
			let start = offset;
			while (start < f.lines.length) {
				let lo = start,
					hi = Math.min(f.lines.length, start + cap);
				while (lo < hi) {
					const end =
						lo === start && hi === f.lines.length
							? hi
							: Math.ceil((lo + hi) / 2);
					const c = make(f, start, end);
					if (
						c.content.length <= cap * 12 &&
						plannedCost(stage, [...current, c], limits.tokenMargin) <= cap
					)
						lo = end;
					else hi = end - 1;
				}
				if (lo > start) {
					current.push(make(f, start, lo));
					start = lo;
				}
				if (start === f.lines.length) break;
				if (current.length) {
					batches.push(current);
					current = [];
					if (batches.length === count) break outer;
					if (start > offset && queue.length > 1) {
						queue.push({ file: f, offset: start });
						break;
					}
				} else start++; // A single over-budget line cannot be quoted safely.
			}
		}
		if (current.length) batches.push(current);
	}
	if (!batches.length)
		throw new Problem(
			"No source lines fit. Increase --max-input or --max-total.",
		);
	const stage =
		direct || maxRequests === 1 || maxTotal < 2 * maxInput ? "direct" : "batch";
	const estimates = localOnly
		? []
		: batches.map((b) => cost(request(stage, b), limits.tokenMargin));
	return {
		fingerprint,
		batches,
		stage,
		estimates,
		filtered,
		lengths,
		limits,
	} as const;
}
export type Plan = ReturnType<typeof prepare>;
export function coverage(plan: Plan, chunks: Chunk[]) {
	const ranges = chunks.map(({ path, startLine, endLine }) => ({
		path,
		startLine,
		endLine,
	}));
	const partialPaths: string[] = [],
		omittedPaths: string[] = [];
	for (const [path, length] of plan.lengths) {
		const lines = ranges
			.filter((r) => r.path === path)
			.reduce((n, r) => n + r.endLine - r.startLine + 1, 0);
		if (!lines) omittedPaths.push(path);
		else if (lines < length) partialPaths.push(path);
	}
	const filesOmitted = omittedPaths.length + plan.filtered;
	return {
		ranges,
		partialPaths,
		omittedPaths,
		filesAnalyzed: plan.lengths.size - omittedPaths.length,
		filesPartial: partialPaths.length,
		filesOmitted,
		filteredFiles: plan.filtered,
		coverage:
			filesOmitted || partialPaths.length
				? ("partial" as const)
				: ("full" as const),
	};
}
