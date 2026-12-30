import { randomUUID } from "node:crypto";
import {
	existsSync,
	lstatSync,
	mkdirSync,
	readdirSync,
	readFileSync,
	realpathSync,
	renameSync,
	unlinkSync,
	writeFileSync,
} from "node:fs";
import { extname, join, resolve } from "node:path";
import { digest } from "../chunks";
import { type Parsed, parseDocument } from "./parse";
export const source = resolve(__dirname, "../../../references/presentations");
export const home = resolve(__dirname, "../../../.repodeck-local/v3/stage4");
export const parserVersion = "pptx-sax-pdfjs6-v2";
export type Item = {
	id: string;
	path: string;
	format: string;
	hash: string;
	bytes: number;
	status: string;
	warnings: string[];
	count: number;
	coverage: number;
	parsed?: Parsed;
};
export function safeDir(dir: string) {
	if (
		!lstatSync(dir).isDirectory() ||
		resolve(realpathSync(dir)) !== resolve(dir)
	)
		throw Error("Indirect directory");
}
export function save(dir: string, name: string, value: unknown) {
	safeDir(dir);
	const file = join(dir, name),
		tmp = join(dir, randomUUID() + ".tmp");
	try {
		writeFileSync(
			tmp,
			typeof value === "string" ? value : JSON.stringify(value),
			{ flag: "wx", mode: 0o600 },
		);
		renameSync(tmp, file);
	} finally {
		if (existsSync(tmp)) unlinkSync(tmp);
	}
}
export function load<T>(dir: string, name: string): T | undefined {
	try {
		safeDir(dir);
		const path = join(dir, name),
			s = lstatSync(path);
		if (!s.isFile() || s.size > 64000000) return;
		const { checksum, data } = JSON.parse(readFileSync(path, "utf8"));
		if (checksum === digest(JSON.stringify(data))) return data;
	} catch {
		return;
	}
}
export function cache(dir: string, name: string, data: unknown) {
	save(dir, name, { data, checksum: digest(JSON.stringify(data)) });
}
export async function inventory(
	root = source,
	dir = home,
	version = parserVersion,
) {
	safeDir(root);
	mkdirSync(dir, { recursive: true });
	safeDir(dir);
	const old = load<{ version: string; items: Item[] }>(dir, "private.json");
	const start = performance.now();
	const names = readdirSync(root).sort();
	if (names.length > 100) throw Error("Inventory exceeds limit");
	let retained = 0;
	let bytes = 0,
		reused = 0;
	const items: Item[] = [],
		seen = new Set<string>();
	for (const path of names) {
		const file = join(root, path),
			s = lstatSync(file),
			format = extname(path).slice(1).toLowerCase();
		const item: Item = {
			id: "ref-" + digest(path),
			path,
			format,
			hash: "",
			bytes: s.size,
			status: "excluded",
			warnings: [],
			count: 0,
			coverage: 0,
		};
		items.push(item);
		if (
			!s.isFile() ||
			s.nlink !== 1 ||
			!(format === "pdf" || format === "pptx") ||
			s.size > 32 * 1024 * 1024 ||
			bytes + s.size > 192 * 1024 * 1024 ||
			performance.now() - start > 240000
		) {
			item.warnings.push("type, link or resource limit");
			continue;
		}
		try {
			const input = readFileSync(file);
			bytes += input.length;
			item.hash = digest(input);
			item.id = "ref-" + item.hash;
			if (seen.has(item.id)) {
				item.status = "duplicate";
				continue;
			}
			const prev =
				old?.version === version
					? old.items.find(
							(p) => p.id === item.id && p.format === format && p.parsed,
						)
					: undefined;
			const parsed = prev?.parsed ?? (await parseDocument(input, format));
			retained += Buffer.byteLength(JSON.stringify(parsed));
			if (retained > 32000000) throw Error("Aggregate parse cap");
			if (prev) reused++;
			seen.add(item.id);
			item.parsed = parsed;
			item.count = parsed.pages.length;
			item.coverage = parsed.pages.filter((p) =>
				p.boxes.some((b) => b.paragraphs.length),
			).length;
			item.warnings = parsed.warnings;
			item.status = item.coverage < item.count ? "review" : "parsed";
		} catch {
			item.status = "failed";
			item.warnings.push("invalid, encrypted, unsupported or over limit");
		}
	}
	cache(dir, "private.json", { version, items });
	return { items, reused, bytes, parseMs: performance.now() - start };
}
