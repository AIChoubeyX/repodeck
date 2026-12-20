import type { z } from "zod";
import { classify } from "../filter";
import { evidenceId } from "./evidence";
import type { Chunk, factSchema, project, Summary } from "./schema";
import { syntax } from "./syntax";
export type Fact = z.infer<typeof factSchema>;
type Project = z.infer<typeof project>;
export function facts(chunks: Chunk[]) {
	const result: Fact[] = [];
	const seen = new Set<string>();
	for (const c of chunks) {
		const item = classify(c.path);
		function add(
			kind: Fact["kind"],
			name: string | undefined | null,
			startLine = c.startLine,
			endLine = startLine,
		) {
			if (
				!name?.trim() ||
				name.length > 200 ||
				startLine < c.startLine ||
				endLine > c.endLine
			)
				return;
			const id = evidenceId(
				{ path: c.path, startLine, endLine },
				`${kind} ${name}`,
			);
			if (seen.has(id)) return;
			seen.add(id);
			result.push({
				id,
				kind,
				name,
				evidence: { path: c.path, startLine, endLine },
			});
		}
		const first = c.content.split("\n").findIndex((l) => l.trim());
		if (first === -1) continue;
		add("language", c.language, c.startLine + first);
		if (item?.entry) add("entry", c.path, c.startLine + first);
		if (item?.config) add("configuration", c.path, c.startLine + first);
		for (const f of c.frameworkHints ?? [])
			add("framework", f, c.startLine, c.endLine);
		if (/(^|\/)package\.json$/i.test(c.path) && c.startLine === 1) {
			try {
				const pkg = JSON.parse(c.content);
				if (typeof pkg.name === "string")
					add("package", pkg.name, 1, c.endLine);
				for (const group of [
					pkg.dependencies,
					pkg.devDependencies,
					pkg.peerDependencies,
					pkg.optionalDependencies,
				]) {
					if (group && typeof group === "object" && !Array.isArray(group))
						for (const name of Object.keys(group))
							if (/^(@[\w.-]+\/)?[\w.-]+$/.test(name))
								add("dependency", name, 1, c.endLine);
				}
			} catch {
				/* incomplete manifest */
			}
		}
		let parsed = false;
		try {
			parsed = syntax(c, add) === true;
		} catch {
			/* malformed or deeply nested syntax */
		}
		for (const [i, line] of c.content.split("\n").entries()) {
			const n = c.startLine + i;
			if (/requirements[^/]*\.txt$/i.test(c.path))
				add(
					"dependency",
					line.match(/^\s*([a-z][\w.-]*)(?=\s|[<>=!~[]|$)/i)?.[1],
					n,
				);
			if (/^\s*(?:#|\/\/|\*)/.test(line)) continue;
			if (c.language === "Python") {
				if (!parsed) {
					if (/^\s*(from|import)\s+/.test(line)) add("import", line.trim(), n);
					if (
						/train_test_split\(|make_pipeline\(|\.score\(|\.predict\(/.test(
							line,
						)
					)
						add("behavior", line.trim(), n);
					add("symbol", line.match(/^\s*(?:def|class)\s+(\w+)/)?.[1], n);
					const route = line.match(
						/^\s*@?(?:app|router|api)\.(get|post|put|patch|delete|route)\(\s*["'](\/[^"']*)["']/i,
					);
					if (route)
						add("route", `${route[1]?.toUpperCase() ?? ""} ${route[2]}`, n);
					if (/^\s*st\.title\(/.test(line))
						add("behavior", "Displays a Streamlit title", n);

					if (/^\s*\w+\.fit\(/.test(line)) {
						add("behavior", "Calls a model fit method", n);
						add("behavior", line.trim(), n);
					}
				}
				add(
					"schema",
					line.match(
						/^\s*class\s+(\w+)\((?:models\.Model|db\.Model|Base)\)/,
					)?.[1],
					n,
				);
			}
			if (c.language === "SQL")
				add(
					"schema",
					line.match(/^\s*CREATE TABLE (?:IF NOT EXISTS )?([\w.]+)/i)?.[1],
					n,
				);
			if (c.language === "Prisma")
				add("schema", line.match(/^\s*model\s+(\w+)\s*\{/)?.[1], n);
			if (/\.(md|rst|txt)$/i.test(c.path) && metricLabel.test(line))
				add("metric", line.trim(), n);
		}
	}
	return result;
}
export const metricLabel =
	/\b(?:accuracy|precision|recall|f1(?: score)?|latency|throughput|coverage|rmse|mae|auc|tests? passed)\b\s*[:=]\s*\d/i;
export function reconcile(r: Project, chunks: Chunk[], summaries: Summary[]) {
	const detected = facts(chunks);
	let changes = 0;
	const manifest = (path: string) =>
		/(?:^|\/)(?:package\.json|requirements[^/]*\.txt|pyproject\.toml)$/i.test(
			path,
		);
	for (const claim of [
		...r.technologyStack,
		...r.features,
		...r.workflows,
		...r.apiEndpoints,
		...r.securityMechanisms,
		...r.dataModels,
		...r.technicalImplementation,
		...r.architecture.components,
		...summaries.flatMap((s) => s.findings),
	]) {
		if (
			claim.status === "implemented" &&
			claim.evidence.every((e) => manifest(e.path))
		) {
			const name = claim.name.toLowerCase().replace(/\.js$/, "");
			claim.status = detected.some(
				(f) => f.kind === "dependency" && f.name.toLowerCase() === name,
			)
				? "installed"
				: "inferred";
			changes++;
		}
	}
	for (const edge of r.architecture.connections) {
		if (
			edge.status === "implemented" &&
			edge.evidence.every((e) => manifest(e.path))
		) {
			edge.status = "inferred";
			changes++;
		}
	}
	for (const f of [...detected].sort(
		(a, b) => Number(b.kind === "dependency") - Number(a.kind === "dependency"),
	)) {
		if (f.kind === "package" && f.evidence.path === "package.json") {
			r.projectName = f.name;
			if (!r.overview.evidence.length) r.overview.evidence.push(f.evidence);
		}
		if (
			["dependency", "language", "framework"].includes(f.kind) &&
			!r.technologyStack.some(
				(t) => t.name.toLowerCase() === f.name.toLowerCase(),
			)
		)
			r.technologyStack.push({
				origin: "local",
				name: f.name,
				status: f.kind === "dependency" ? "installed" : "inferred",
				description:
					f.kind === "dependency"
						? "Declared dependency. Installation not verified."
						: `Detected ${f.kind} indicator.`,
				evidence: [f.evidence],
			});
		const target =
			f.kind === "route"
				? r.apiEndpoints
				: f.kind === "schema"
					? r.dataModels
					: f.kind === "behavior"
						? r.features
						: null;
		if (
			target &&
			!target.some(
				(c) =>
					c.name === f.name &&
					c.evidence.some(
						(e) =>
							e.path === f.evidence.path &&
							e.startLine <= f.evidence.startLine &&
							e.endLine >= f.evidence.endLine,
					),
			)
		) {
			target.push({
				origin: "local",
				name: f.name,
				description: "Source pattern detected. Runtime behavior is unverified.",
				status: "inferred",
				evidence: [f.evidence],
			});
			changes++;
		}
		if (
			f.kind === "metric" &&
			!r.evaluationMetrics.some((m) => m.quote === f.name)
		) {
			r.evaluationMetrics.push({ quote: f.name, evidence: [f.evidence] });
			changes++;
		}
	}
	for (const s of summaries)
		for (const finding of s.findings) {
			if (
				![
					...r.features,
					...r.technicalImplementation,
					...r.technologyStack,
				].some(
					(c) =>
						c.name === finding.name &&
						c.evidence.some((e) =>
							finding.evidence.some(
								(ref) => ref.path === e.path && ref.startLine === e.startLine,
							),
						),
				)
			) {
				r.technicalImplementation.push(finding);
				changes++;
			}
		}
	if (changes)
		r.limitations.push(
			"Local checks supplemented or reclassified findings. Matched patterns do not prove execution.",
		);
	return detected;
}
