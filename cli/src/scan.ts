import { isUtf8 } from "node:buffer";
import { lstatSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import ignore, { type Ignore } from "ignore";
import { analyzer } from "./analyze";
import { classify, sensitive, skipDir, suspicious } from "./filter";
import { type Report, reportSchema } from "./report";

export const defaults = {
	maxFiles: 100,
	maxFileBytes: 128 * 1024,
	maxBytes: 1024 * 1024,
};
type Rule = { prefix: string; matcher: Ignore };
type Candidate = NonNullable<ReturnType<typeof classify>>;
export function scan(
	target: string,
	options: Partial<typeof defaults> = {},
	hooks?: {
		inspect?: (path: string, content: string) => void;
		exclude?: (path: string, reason: string) => void;
		local?: {
			include?: (path: string, directory: boolean) => boolean;
			stop: (phase: "walk" | "read", size: number) => boolean;
			accept: (
				path: string,
				content: string,
				size: number,
				hashInput: Buffer,
			) => void;
		};
		order?: Map<string, number>;
	},
): Report {
	const limits = { ...defaults, ...options };
	const root = resolve(target);
	const privateDecks =
		/(?:^|\/)(?:references\/presentations|\.repodeck-local\/v3\/stage4)(?:\/|$)/i;
	if (!lstatSync(root, { throwIfNoEntry: false })?.isDirectory())
		throw Error("Choose an existing directory, excluding symbolic links.");
	if (privateDecks.test(realpathSync(root).replaceAll("\\", "/")))
		throw Error("Private presentation directory excluded");
	const stats: Report["statistics"] = {
		totalFilesDiscovered: 0,
		includedFiles: 0,
		excludedFiles: 0,
		totalSelectedBytes: 0,
		excludedByReason: {},
		skippedDirectories: 0,
		skippedLinks: 0,
	};
	const report: Report = {
		schemaVersion: "1.0",
		projectName: null,
		description: null,
		languages: [],
		frameworks: [],
		dependencies: [],
		directoryStructure: [],
		entryPoints: [],
		documentation: [],
		configurationFiles: [],
		selectedFiles: [],
		statistics: stats,
		warnings: [],
	};
	const candidates: Candidate[] = [];
	const warnings = new Set<string>();
	let currentPath = "";
	function exclude(reason: string) {
		hooks?.exclude?.(currentPath, reason);
		stats.excludedFiles++;
		stats.excludedByReason[reason] = (stats.excludedByReason[reason] ?? 0) + 1;
	}
	function walk(prefix: string, rules: Rule[]) {
		if (hooks?.local?.stop("walk", 0)) return;
		const entries = readdirSync(join(root, prefix), { withFileTypes: true });
		const local = entries.find((e) => e.name === ".gitignore");
		if (local && !local.isDirectory()) {
			const file = join(root, prefix, ".gitignore");
			if (!local.isFile() || lstatSync(file).size > 1048576)
				throw Error("Cannot safely read .gitignore");
			rules = [
				...rules,
				{ prefix, matcher: ignore().add(readFileSync(file, "utf8")) },
			];
		}
		for (const entry of entries) {
			if (hooks?.local?.stop("walk", 1)) return;
			if (entry.isSymbolicLink()) {
				stats.skippedLinks++;
				continue;
			}
			const path = prefix + entry.name;
			if (
				hooks?.local?.include &&
				!hooks.local.include(path, entry.isDirectory())
			)
				continue;
			if (privateDecks.test(join(root, path).replaceAll("\\", "/"))) {
				stats.skippedDirectories++;
				continue;
			}
			const dir = entry.isDirectory();
			let ignored = false;
			for (const rule of rules) {
				const result = rule.matcher.test(
					path.slice(rule.prefix.length) + (dir ? "/" : ""),
				);
				if (result.ignored) ignored = true;
				if (result.unignored) ignored = false;
			}
			const privateName =
				sensitive.test(entry.name) ||
				suspicious.test(entry.name) ||
				entry.name.includes("\\");
			if (dir) {
				if (
					ignored ||
					privateName ||
					skipDir.test(entry.name) ||
					(hooks?.local && entry.name === ".repodeck-local")
				) {
					stats.skippedDirectories++;
					continue;
				}
				try {
					walk(`${path}/`, rules);
				} catch {
					stats.skippedDirectories++;
					warnings.add("Skipped an unreadable directory or ignore file.");
				}
			} else if (entry.isFile()) {
				currentPath = path;
				stats.totalFilesDiscovered++;
				if (ignored) {
					exclude("ignored");
					continue;
				}
				if (privateName) {
					exclude("sensitive");
					continue;
				}
				const candidate = classify(path);
				if (candidate) candidates.push(candidate);
				else exclude("unsupportedOrGenerated");
			}
		}
	}
	walk("", []);
	candidates.sort(
		(a, b) =>
			(hooks?.order?.get(a.path) ?? Infinity) -
				(hooks?.order?.get(b.path) ?? Infinity) ||
			a.priority - b.priority ||
			(a.path < b.path ? -1 : 1),
	);
	const analysis = analyzer(report);
	const languages = new Set<string>();
	const dirs = new Set<string>();
	for (const item of candidates) {
		const { path, language, reason } = item;
		currentPath = path;
		let bytes: Buffer;
		try {
			const file = join(root, path);
			const stat = lstatSync(file);
			if (!stat.isFile()) {
				exclude("changed");
				continue;
			}
			if (stat.size > limits.maxFileBytes) {
				exclude("fileSize");
				continue;
			}
			if (hooks?.local?.stop("read", stat.size)) break;
			bytes = readFileSync(file);
		} catch {
			exclude("unreadable");
			warnings.add("Some files could not be read.");
			continue;
		}
		if (!isUtf8(bytes) || bytes.includes(0)) {
			exclude("binary");
			continue;
		}
		let content = bytes.toString().replace(/^\uFEFF/, "");
		if (!content.trim()) {
			exclude("empty");
			continue;
		}
		if (
			content.includes('"schemaVersion"') &&
			content.includes('"selectedFiles"') &&
			content.includes('"statistics"')
		) {
			exclude("report");
			continue;
		}
		if (suspicious.test(content)) {
			exclude("possibleSecret");
			warnings.add(
				"Excluded files with possible secrets. Review before sharing.",
			);
			continue;
		}
		if (path.endsWith(".ipynb")) {
			try {
				const notebook = JSON.parse(content);
				content = notebook.cells
					.filter((cell: { cell_type: string }) => cell.cell_type === "code")
					.map((cell: { source: string | string[] }) =>
						Array.isArray(cell.source) ? cell.source.join("") : cell.source,
					)
					.join("\n");
				if (!content.trim() || suspicious.test(content)) {
					if (hooks?.local) exclude("unsafeNotebook");
					continue;
				}
			} catch {
				if (hooks?.local) exclude("invalidNotebook");
				continue;
			}
		}
		if (hooks?.local) {
			hooks.local.accept(path, content, bytes.length, bytes);
			continue;
		}
		hooks?.inspect?.(path, content);
		analysis.inspect(path, content);
		if (language) languages.add(language);
		if (item.entry) report.entryPoints.push(path);
		if (item.doc) report.documentation.push(path);
		if (item.config) report.configurationFiles.push(path);
		const parts = path.split("/");
		parts.pop();
		while (parts.length) {
			dirs.add(parts.join("/"));
			parts.pop();
		}
		if (stats.includedFiles >= limits.maxFiles) {
			exclude("fileCount");
			continue;
		}
		if (stats.totalSelectedBytes + bytes.length > limits.maxBytes) {
			exclude("totalSize");
			continue;
		}
		report.selectedFiles.push({
			path,
			language,
			reason,
			size: bytes.length,
			content,
		});
		stats.totalSelectedBytes += bytes.length;
		stats.includedFiles++;
	}
	analysis.finish();
	report.languages = [...languages].sort();
	report.directoryStructure = [...dirs].sort();
	report.warnings.push(...warnings);
	return reportSchema.parse(report);
}
