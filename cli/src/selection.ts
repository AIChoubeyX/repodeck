import { createHash } from "node:crypto";
import { posix } from "node:path";
import { tokens } from "./ai/prompts";
import { classify, sensitive, suspicious } from "./filter";
import { repositoryMap } from "./investigation";
import { type defaults, scan } from "./scan";
export type Row = {
	path: string;
	category: string;
	module: string;
	score: number;
	reason: string;
	cost: number;
	findings: number;
	evidence: boolean;
	selected: boolean;
	analyzed: boolean;
};
export function moduleName(path: string) {
	const parts = path
		.split("/")
		.slice(0, -1)
		.filter(
			(s) => !/^src$|^lib$|^modules?$|^features?$|^apps$|^packages$/i.test(s),
		);
	return parts.slice(0, 2).join("/") || "root";
}
function classifyCode(path: string, content: string) {
	const c = classify(path);
	const rules: [boolean, string, number][] = [
		[/\b(?:test|spec|tests|__tests__)\b|test_/i.test(path), "Tests", 24],
		[/\.(?:css|scss|less)$/i.test(path), "Styles", 8],
		[c?.reason === "Dependency manifest", "Manifest", 76],
		[!!c?.doc, "Documentation", /readme|architecture/i.test(path) ? 160 : 65],
		[!!c?.config, "Configuration", 18],
		[
			/train_test_split|\.fit\(|\.predict\(|\.forward\(|torch\.|pipeline\(/.test(
				content,
			),
			"ML pipeline",
			98,
		],
		[
			/\b(?:worker|jobs?|queues?|scheduler|tasks?)\b/i.test(path) ||
				/new (?:Worker|Queue)\(/.test(content),
			"Background jobs",
			92,
		],
		[/auth|permission|signIn|login/i.test(path), "Identity", 88],
		[/controller/i.test(path), "Controller", 88],
		[/service|domain|usecases?|business/i.test(path), "Business service", 90],
		[
			/routes?|\/api\//i.test(path) ||
				/\b(?:app|router)\.(?:post|get|put|patch|delete)\(/.test(content),
			"API",
			90,
		],
		[/migrations?/i.test(path), "Migration", 40],
		[
			/model|schema|prisma|entity|database|\.sql$/i.test(path),
			"Data model",
			69,
		],
		[/page\.[jt]sx?$/i.test(path), "Page", 84],
		[!!c?.entry, "Entry", 118],
		[/parser|transform|process|dataset|etl/i.test(path), "Processing", 80],
		[/component|[jt]sx$/i.test(path), "Component", 38],
		[/utils?|helpers?/i.test(path), "Utility", 28],
		[true, "Implementation", 56],
	];
	const [, category, base] = rules.find((r) => r[0]) ?? [
		true,
		"Implementation",
		56,
	];
	const density = Math.min(
		16,
		(
			content.match(
				/\b(?:export|async|class|def|function|await|SELECT|INSERT)\b/g,
			) ?? []
		).length,
	);
	return { category, score: base + density };
}
export function select(
	root: string,
	limits: Partial<typeof defaults> = {},
	audit = false,
) {
	const map = repositoryMap();
	const rows = new Map<string, Row>(),
		refs = new Map<string, string[]>(),
		hashes = new Map<string, string>();
	const row = (path: string): Row => ({
		path,
		category: "Excluded",
		module: moduleName(path),
		score: 0,
		reason: "",
		cost: 0,
		findings: 0,
		evidence: false,
		selected: false,
		analyzed: false,
	});
	const exclude = (path: string, reason: string) => {
		if (rows.has(path) && ["fileCount", "totalSize"].includes(reason)) return;
		rows.set(path, {
			...row(path),
			reason,
			category:
				reason === "sensitive" || reason === "possibleSecret"
					? "Sensitive"
					: reason === "unsupportedOrGenerated"
						? "Generated or unsupported"
						: "Excluded",
		});
	};
	scan(root, limits, {
		exclude,
		inspect(path, content) {
			const item = {
				...row(path),
				...classifyCode(path, content),
				cost: audit ? tokens(content) : Math.ceil(content.length / 4),
			};
			const hash = createHash("sha256").update(content).digest("hex");
			if (hashes.has(hash)) {
				item.score = 1;
				item.category = "Duplicate";
			} else hashes.set(hash, path);
			rows.set(path, item);
			if (publicPath(path)) map.index(item, content);
			const imports = Array.from(
				content.matchAll(
					/^\s*import\s+(?:[^;\n]*?\s+from\s+)?["'](\.[^"'\n]+)["']/gm,
				),
				(m) => posix.join(posix.dirname(path), m[1] ?? ""),
			).slice(0, 50);
			refs.set(path, imports);
		},
	});
	const links: { from: string; to: string }[] = [];
	for (const [from, names] of refs)
		for (const n of names) {
			const key = n.replace(/\.jsx?$/, "");
			const dest = [
				n,
				`${key}.ts`,
				`${key}.tsx`,
				`${key}.js`,
				`${key}.jsx`,
				`${key}/index.ts`,
				`${key}/index.tsx`,
			].find((p) => refs.has(p));
			if (!dest) continue;
			const target = rows.get(dest);
			if (!target) continue;
			if (target.score > 1) target.score = Math.min(130, target.score + 4);
			links.push({ from, to: dest });
			map.link(from, dest);
		}
	for (const r of rows.values()) if (r.score > 1) r.score += map.boost(r.path);
	const eligible = [...rows.values()]
		.filter((r) => r.score > 0)
		.sort((a, b) => b.score - a.score || a.path.localeCompare(b.path, "en"));
	const seen = new Map<string, number>();
	const ranked = eligible
		.map((r) => {
			const count = seen.get(r.module) ?? 0;
			seen.set(r.module, count + 1);
			return { r, rank: r.score - Math.min(60, count * 12) };
		})
		.sort((a, b) => b.rank - a.rank);
	const order = new Map(ranked.map(({ r }, i) => [r.path, i]));
	const report = scan(root, limits, {
		order,
		exclude: (path, why) => {
			const r = rows.get(path);
			if (r) r.reason = why;
		},
	});
	for (const f of report.selectedFiles) {
		const r = rows.get(f.path);
		if (r) {
			r.selected = true;
			r.reason = "selected by relevance and module balance";
		}
	}
	return { report, rows, links, map, eligible: eligible.length };
}
export function publicPath(path: string) {
	return (
		path.length <= 180 &&
		!sensitive.test(path) &&
		!suspicious.test(path) &&
		!/(?:gsk_|gh[pousr]_|AIza|\bsk-|AKIA|[A-Za-z0-9_]{36,})/i.test(path) &&
		!path.includes("..") &&
		/^[-\w@()[\]][-\w@()[\].]*(?:\/[-\w@()[\]][-\w@()[\].]*)*$/.test(path)
	);
}
