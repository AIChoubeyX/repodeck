import { lstatSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Layout, Level, Role } from "./patterns";
import { modes, PresentationIndex } from "./search";
import { home, safeDir, save } from "./store";

type Label = [
	string,
	Level,
	Role | null,
	Layout | null,
	string | null,
	string | null,
	string[],
];
export async function benchmark(dir = home) {
	safeDir(dir);
	const stat = lstatSync(join(dir, "labels.json"));
	if (!stat.isFile() || stat.size > 128000)
		throw Error("Invalid benchmark label file");
	const labels: Label[] = JSON.parse(
		readFileSync(join(dir, "labels.json"), "utf8"),
	);
	const index = PresentationIndex.open(dir);
	if (
		labels.length > 100 ||
		labels.some(([, level, , , , , answers]) =>
			answers.some(
				(ref) =>
					index.state.records.filter(
						(p) =>
							p.level === level &&
							p.doc.slice(4, 11) + ":" + p.pages[0] === ref,
					).length !== 1,
			),
		)
	)
		throw Error("Refresh benchmark source labels");
	const detail = [],
		metrics = [];
	for (const representation of ["projection", "structured"] as const)
		for (const mode of modes) {
			if (mode === "metadata" && representation === "projection") continue;
			const total = {
				mode,
				representation,
				positive: 0,
				negative: 0,
				abstain: 0,
				slots: 0,
				labels: 0,
				hits: 0,
				rr: 0,
				returned: 0,
				irrelevant: 0,
				role: 0,
				roleN: 0,
				category: 0,
				categoryN: 0,
				purpose: 0,
				purposeN: 0,
				distinct: 0,
				duplicates: 0,
				suspect: 0,
				ms: 0,
			};
			for (const [
				text,
				level,
				role,
				layout,
				category,
				purpose,
				answers,
			] of labels) {
				const start = performance.now();
				const filtered = mode === "metadata" || mode === "hierarchical";
				const list = await index.search({
					text,
					level,
					layout: (filtered && layout) || undefined,
					role: (filtered && role) || undefined,
					purpose: purpose ?? undefined,
					category: category ?? undefined,
					mode,
					representation,
				});
				const ms = performance.now() - start;
				const refs = list.map(
					(r) => r.pattern.doc.slice(4, 11) + ":" + r.pattern.pages[0],
				);
				const hits = refs.filter((r) => answers.includes(r)).length;
				total.ms += ms;
				total.distinct += new Set(list.map((r) => r.pattern.doc)).size;
				total.duplicates +=
					list.length -
					new Set(
						list.map((r) =>
							[
								r.pattern.structure,
								r.pattern.roles,
								r.pattern.layout,
								r.pattern.density,
							].join("|"),
						),
					).size;
				total.returned += list.length;
				total.irrelevant += list.length - hits;
				for (const { pattern: p } of list) {
					if (role) {
						total.roleN++;
						if (p.roles.includes(role)) total.role++;
					}
					if (category) {
						total.categoryN++;
						if (p.category.includes(category)) total.category++;
					}
					if (purpose) {
						total.purposeN++;
						if (p.purpose === purpose) total.purpose++;
					}
					const { id, doc, pages, parent, ...safe } = p;
					if (
						/@|https?:|\d+\s*%|\b\d{3,}\b|ignore previous|password/i.test(
							JSON.stringify(safe),
						)
					)
						total.suspect++;
				}
				if (answers.length) {
					total.positive++;
					total.labels += answers.length;
					total.hits += hits;
					total.slots += 3;
					const rank = refs.findIndex((r) => answers.includes(r)) + 1;
					if (rank) total.rr += 1 / rank;
				} else {
					total.negative++;
					if (!list.length) total.abstain++;
				}
				detail.push({ text, mode, representation, answers, refs, ms });
			}
			metrics.push(total);
		}
	save(
		dir,
		"benchmark.json",
		JSON.stringify(
			{ metrics, detail, peakKiB: process.resourceUsage().maxRSS },
			null,
			2,
		),
	);
	return metrics;
}
