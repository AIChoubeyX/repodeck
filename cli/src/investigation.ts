import { createHash } from "node:crypto";
import { z } from "zod";
import { sensitive, suspicious } from "./filter";
import { factSchema, type Packet } from "./knowledge";
import type { Row } from "./selection";
import { suspect } from "./semantic";

const request = z.discriminatedUnion("op", [
	z.strictObject({
		op: z.enum(["search_code", "inspect_module", "read_symbol"]),
		query: z.string().trim().min(2).max(70),
	}),
	z.strictObject({
		op: z.literal("read_file"),
		path: z.string().max(180),
		start: z.int().positive(),
		lines: z.int().min(1).max(12),
	}),
	z.strictObject({
		op: z.literal("follow_imports"),
		path: z.string().max(180),
	}),
	z.strictObject({ op: z.enum(["inspect_routes", "inspect_schema"]) }),
]);
const symbol =
	/\b(?:function|class|def|fn|func|interface|const|type)\s+([A-Za-z_]\w{1,60})/;
const route =
	/\b\w*(?:app|router|server|api)\.(?:get|post|put|patch|delete|use)\s*\(/i;
const schema =
	/\b(?:CREATE TABLE|REFERENCES|INSERT INTO|UPDATE \w+ SET|FROM \w+ WHERE)\b/i;
const terms = (s: string) => s.toLowerCase().match(/[a-z]{4,}/g) ?? [];
const ignored =
	/^(?:about|project|build|using|application|with|from|that|this|install|your|getting|started|readme|react|next|typescript|setup|running|documentation)$/;
const safe = (s: string) => !suspect.test(s) && !suspicious.test(s);
type Unit = {
	path: string;
	module: string;
	role: string;
	language: string;
	lines: string[];
	symbols: string[];
	exports: string[];
	routes: number[];
	schema: number[];
	imports: string[];
};
export function repositoryMap() {
	const files = new Map<string, Unit>(),
		words = new Set<string>(),
		retrieved = new Set<string>();
	let bytes = 0,
		ranges = 0,
		remaining = 16000;
	// Only scanner-approved inputs. All operations run in memory, including read_file.
	function index(row: Row, content: string) {
		if (
			files.size >= 2000 ||
			bytes + content.length > 8_000_000 ||
			row.path.length > 100 ||
			!safe(row.path) ||
			sensitive.test(row.path) ||
			suspicious.test(content) ||
			row.category === "Duplicate"
		)
			return;
		const lines = content.split(/\r?\n/),
			symbols: string[] = [],
			exports: string[] = [],
			routes: number[] = [],
			definitions: number[] = [];
		for (const [i, l] of lines.entries()) {
			if (l.length > 1200 || !safe(l)) continue;
			const name = l.match(symbol)?.[1];
			if (name && symbols.length < 100) {
				symbols.push(name);
				if (/\bexport\b/.test(l)) exports.push(name);
			}
			if (route.test(l)) routes.push(i + 1);
			if (schema.test(l)) definitions.push(i + 1);
			if (row.category === "Documentation" && i < 70)
				for (const t of terms(l))
					if (!ignored.test(t) && words.size < 120) words.add(t);
		}
		files.set(row.path, {
			path: row.path,
			module: row.module,
			role: row.category,
			language: row.path.split(".").pop() ?? "unknown",
			lines,
			symbols,
			exports,
			routes,
			schema: definitions,
			imports: [],
		});
		bytes += content.length;
	}
	function link(from: string, to: string) {
		const f = files.get(from);
		if (f && files.has(to) && !f.imports.includes(to)) f.imports.push(to);
	}
	function boost(path: string) {
		const f = files.get(path);
		if (!f || /Tests|Styles|Documentation/.test(f.role)) return 0;
		const relevant = new Set(
			terms([path, ...f.exports, ...f.symbols].join(" ")).filter((w) =>
				words.has(w),
			),
		);
		return (
			Math.min(36, relevant.size * 8) +
			Math.min(f.schema.length * 4 + f.routes.length * 4, 24) +
			Math.min(f.imports.length, 6)
		);
	}
	function query(raw: unknown) {
		const q = request.parse(raw),
			out: { path: string; start: number; end: number; content: string }[] = [];
		if ("path" in q && !files.has(q.path)) throw Error("Outside indexed scope");
		const add = (path: string, start: number, n = 3) => {
			if (out.length >= 6 || ranges >= 64 || remaining <= 0) return;
			const lines = files.get(path)?.lines.slice(start - 1, start - 1 + n);
			if (!lines?.length) return;
			const content = lines.join("\n");
			if (
				!safe(content) ||
				!content.trim() ||
				content.length > Math.min(1500, remaining)
			)
				return;
			remaining -= content.length;
			ranges++;
			retrieved.add(path);
			out.push({ path, start, end: start + lines.length - 1, content });
		};
		if (q.op === "read_file") add(q.path, q.start, q.lines);
		else if (q.op === "follow_imports")
			for (const p of files.get(q.path)?.imports ?? []) add(p, 1);
		else
			for (const f of files.values()) {
				if (out.length >= 6) break;
				if (q.op === "inspect_schema" || q.op === "inspect_routes") {
					for (const i of q.op === "inspect_schema" ? f.schema : f.routes)
						add(f.path, i);
					continue;
				}
				if (!("query" in q)) continue;
				const term = q.query.toLowerCase();
				if (q.op === "inspect_module") {
					if (f.module.toLowerCase().includes(term)) add(f.path, 1);
					continue;
				}
				if (q.op === "search_code" && f.path.toLowerCase().includes(term))
					add(f.path, 1);
				const i = f.lines.findIndex((l) =>
					q.op === "read_symbol"
						? l.match(symbol)?.[1]?.toLowerCase() === term
						: l.toLowerCase().includes(term),
				);
				if (i >= 0) add(f.path, i + 1, 5);
			}
		return out;
	}
	return { index, files, link, boost, query, words, retrieved };
}

const rules: Record<string, RegExp> = {
	insert: /\binsert\s+into\s+["\x60]?([a-z]\w*)/i,
	read: /\bselect\b.+?\bfrom\s+([a-z]\w*)/i,
	table: /\bcreate table (?:if not exists )?([a-z]\w*)/i,
	reference: /\breferences\s+([a-z]\w*)/i,
	loop: /for\s*\(.*?(?:of\s+|<\s*)(?:\w+\.)?(\w+)(?:\.length|\s*\))/,
	enqueue: /\b(\w*queue)\.add\(/i,
	time: /\bnew (Date)\(.+(?:delay|interval|offset)/i,
	delay: /^(delay)\s*[:,]/i,
	transaction: /\b(withTransaction)\(/,
	worker: /\bnew (Worker)[<(]/,
	queue: /\bnew (Queue)[<(]/,
	interval: /\b(setInterval)\(/,
	library:
		/\b(?:from|require\()\s*['"](?:@elastic\/)?(bullmq|ioredis|pg|express|nodemailer|react|elasticsearch)['"]/,
	client: /\bnew (Redis|Pool|Client)\(/,
	call: /\b(?:apiFetch|fetch|axios\.\w+)\(.*?['"](\/[\w/-]+)['"]/,
	recovery: /\b(?:await|return)\s+\w*(reconcil)\w*\(/i,
	parse: /\b((?:parse|validate)\w*File)\(/i,
	state: /\b(?:status|state)\s*=\s*['"](\w+)['"]/i,
	invoke: /\b(?:await|return)\s+(?:\w+\.)?(\w+)\(/,
};
export function investigate(
	map: ReturnType<typeof repositoryMap>,
	rows: Map<string, Row>,
	total: number,
) {
	const facts: Packet["facts"] = [];
	const score = (f: Unit) =>
		(rows.get(f.path)?.score ?? 0) +
		Math.min(45, f.schema.length * 10) +
		(/service|jobs|controller/i.test(f.role) ? 22 : 0);
	const ranked = [...map.files.values()]
		.filter((f) => !/^Tests|Styles$/.test(f.role))
		.sort((a, b) => score(b) - score(a) || a.path.localeCompare(b.path, "en"));
	const visited = new Set<string>();
	const ordered = new Set(ranked.slice(0, 30));
	for (const op of ["inspect_routes", "inspect_schema"])
		for (const hit of map.query({ op })) {
			const unit = map.files.get(hit.path);
			if (unit && ranked.includes(unit)) ordered.add(unit);
		}
	for (const f of ordered) {
		if (ordered.size >= 66) break;
		for (const path of f.imports) {
			const target = map.files.get(path);
			if (target && target.role !== "Tests") ordered.add(target);
		}
	}
	for (const f of ranked) ordered.add(f);
	const hash = createHash("sha256").update("knowledge-v2");
	for (const f of ranked) hash.update(JSON.stringify([f.path, f.lines]));
	const seen = new Set<string>();
	for (const file of ordered) {
		if (visited.size >= 160) break;
		const { path, lines, role } = file;
		visited.add(path);
		function emit(kind: string, value: string, line: number) {
			if (kind === "doc" && !/\.(?:md|mdx|rst|txt|adoc)$/i.test(path)) return;
			const key = [path, kind, value].join("|");
			if (
				seen.has(key) ||
				value.length > 100 ||
				!safe(value) ||
				!value.trim() ||
				!/^[\w ./-]+$/.test(value) ||
				facts.length >= 800
			)
				return;
			seen.add(key);
			map.retrieved.add(path);
			const parsed = factSchema.safeParse({
				path,
				line,
				end: line,
				kind: kind as Packet["facts"][number]["kind"],
				value,
				id:
					"k" +
					createHash("sha256")
						.update(key + "|" + line)
						.digest("hex")
						.slice(0, 14),
			});
			if (parsed.success) facts.push(parsed.data);
		}
		let section = "purpose";
		for (const [i, raw] of lines.entries()) {
			const l = raw.trim(),
				n = i + 1;
			if (!l || l.length > 1000 || !safe(l)) continue;
			if (role === "Documentation") {
				if (l.startsWith("#")) {
					section = /roadmap|future|planned/i.test(l)
						? "planned"
						: /setup|install|usage/i.test(l)
							? "setup"
							: /workflow|how it works/i.test(l)
								? "workflow"
								: /feature/i.test(l)
									? "feature"
									: /architecture/i.test(l)
										? "architecture"
										: /stack/i.test(l)
											? "stack"
											: /users|audience/i.test(l)
												? "users"
												: /problem/i.test(l)
													? "problem"
													: "purpose";
					continue;
				}
				const prose =
					l
						.replace(/^[-* ]+/, "")
						.replace(/[*,\x60]/g, "")
						.split(/[.!?]\s/)[0] ?? "";
				if (
					/^[a-z][\w -]{14,98}\.?$/i.test(prose) &&
					!/\d|https?|@|please|command|run |npm |www|contact/i.test(prose)
				)
					emit("doc", section + " " + prose.slice(0, 85), n);
				continue;
			}
			if (/^(\/\/|\/\*|\*|#|--)/.test(l)) continue;

			for (const [kind, re] of Object.entries(rules)) {
				const m = l.match(re);
				if (m?.[1]) emit(kind, m[1], n);
			}
			if (route.test(l)) {
				const api = l.match(
					/\.(get|post|put|delete|patch|use)\(\s*['"](\/[\w/-]*)['"]/i,
				);
				if (api?.[1] && api[2])
					emit("route", api[1].toUpperCase() + " " + api[2], n);
			}
		}
		for (const target of file.imports) {
			const stem = (target.split("/").pop() ?? target).replace(/\.[^.]+$/, "");
			const i = lines.findIndex(
				(l) => l.includes("from ") && l.includes("/" + stem),
			);
			if (i >= 0) emit("import", target, i + 1);
		}
	}
	const weight = (k: string) =>
		k === "invoke" ? 0 : k === "import" ? 1 : k === "library" ? 2 : 3;
	const compact = facts
		.sort((a, b) => weight(b.kind) - weight(a.kind))
		.slice(0, 210);
	return {
		version: 2 as const,
		digest: hash.digest("hex"),
		coverage: {
			discovered: total,
			indexed: map.files.size,
			retrieved: map.retrieved.size,
			analyzed: visited.size,
		},
		facts: compact,
	};
}
