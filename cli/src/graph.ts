import { posix } from "node:path";
import ts from "typescript";
import { type Chunk, digest } from "./chunks";
import type { HybridIndex, Options } from "./hybrid";
import { eligible, type Query, type RepositoryIndex } from "./retrieval";

export const relations = [
	"contains",
	"exports",
	"imports",
	"calls",
	"registers_route",
	"reads_data",
	"writes_data",
	"consumes_job",
	"produces_job",
] as const;
export type Relation = (typeof relations)[number];
type Edge = {
	from: string;
	to: string;
	type: Relation;
	status: "verified" | "candidate" | "unresolved";
	method: string;
	ref: string;
	path: string;
	start: number;
	end: number;
};
type Node = { id: string; kind: string; name: string; ref: string };
type Expansion = {
	depth?: number;
	direction?: "in" | "out" | "both";
	types?: Relation[];
	limit?: number;
	perSeed?: number;
	objective?: string;
};
export class EvidenceGraph {
	readonly nodes = new Map<string, Node>();
	readonly edges: Edge[] = [];
	readonly chunks = new Map<string, Chunk>();
	readonly outgoing = new Map<string, Edge[]>();
	readonly incoming = new Map<string, Edge[]>();
	readonly generation: number;
	readonly ms: number;
	readonly scope: string;
	partial = false;
	constructor(readonly index: RepositoryIndex) {
		const begin = performance.now();
		this.generation = index.generation;
		this.scope = index.scope;
		const files = new Map<string, Chunk[]>();
		const node = (
			kind: string,
			name: string,
			c: Chunk,
			id = digest(JSON.stringify([this.scope, kind, name])),
		) => {
			if (!this.nodes.has(id))
				this.nodes.set(id, { id, kind, name, ref: c.id });
			return id;
		};
		const add = (
			from: string,
			to: string,
			type: Relation,
			c: Chunk,
			method: string,
			status: Edge["status"] = "verified",
		) => {
			if (this.edges.length >= 60000) {
				this.partial = true;
				return;
			}
			const e = {
				from,
				to,
				type,
				method,
				status,
				ref: c.id,
				path: c.path,
				start: c.start,
				end: c.end,
			};
			this.edges.push(e);
			for (const [map, id] of [
				[this.outgoing, from],
				[this.incoming, to],
			] as const) {
				const list = map.get(id) ?? [];
				list.push(e);
				map.set(id, list);
			}
		};
		const tables = new Map<string, Chunk[]>();
		for (const c of index.chunks()) {
			this.chunks.set(c.id, c);
			const list = files.get(c.path) ?? [];
			list.push(c);
			files.set(c.path, list);
			node(c.type, c.symbol || c.path, c, c.id);
			const file = node("file", c.path, c);
			add(file, c.id, "contains", c, "partition");
			if (c.type === "route")
				add(
					file,
					c.id,
					"registers_route",
					c,
					"literal HTTP-style call",
					"candidate",
				);
			for (const m of c.content.matchAll(
				/\bCREATE TABLE (?:IF NOT EXISTS )?(\w+)/gi,
			)) {
				const key = m[1]?.toLowerCase() ?? "";
				tables.set(key, [...(tables.get(key) ?? []), c]);
			}
		}
		// Preserve gaps omitted by partition (whitespace-only slices).
		const offsets = new Map<string, number>();
		const assemble = (list: Chunk[]) => {
			let text = "",
				line = 1,
				column = 1;
			for (const c of list) {
				if (c.start > line) {
					text += "\n".repeat(c.start - line);
					column = 1;
				}
				text += " ".repeat(Math.max(0, c.startColumn - column));
				offsets.set(c.id, text.length);
				text += c.content;
				line = c.end;
				column = c.endColumn + 1;
				if (c.content.endsWith("\n")) {
					line++;
					column = 1;
				}
			}
			return text;
		};
		const sources = new Map<string, ts.SourceFile>();
		for (const [path, list] of files) {
			if (!/\.[cm]?[jt]sx?$/.test(path)) continue;
			sources.set(
				path,
				ts.createSourceFile(path, assemble(list), ts.ScriptTarget.Latest, true),
			);
		}
		const cfg = files
			.get("tsconfig.json")
			?.map((c) => c.content)
			.join("");
		const options: ts.CompilerOptions = {
			noLib: true,
			noResolve: false,
			allowJs: true,
			types: [],
			target: ts.ScriptTarget.Latest,
			module: ts.ModuleKind.ESNext,
		};
		if (cfg) {
			const parsed = ts.parseConfigFileTextToJson("tsconfig.json", cfg).config
				?.compilerOptions;
			if (parsed?.paths && typeof parsed.paths === "object") {
				options.paths = Object.fromEntries(
					Object.entries(parsed.paths as Record<string, string[]>)
						.slice(0, 64)
						.filter(
							([, v]) =>
								Array.isArray(v) &&
								v.length <= 8 &&
								v.every((x) => typeof x === "string"),
						),
				);
				options.baseUrl =
					typeof parsed.baseUrl === "string" ? parsed.baseUrl : ".";
			}
		}
		const resolve = (spec: string, path: string) => {
			const bases: string[] = [];
			if (spec.startsWith("."))
				bases.push(posix.join(posix.dirname(path), spec));
			else
				for (const [pattern, targets] of Object.entries(options.paths ?? {})) {
					if (
						pattern === spec ||
						(pattern.endsWith("*") && spec.startsWith(pattern.slice(0, -1)))
					)
						for (const t of targets)
							bases.push(
								posix.join(
									options.baseUrl ?? ".",
									t.replace("*", spec.slice(pattern.length - 1)),
								),
							);
				}
			const paths = new Set(
				bases
					.flatMap((base) =>
						[
							"",
							".ts",
							".tsx",
							".js",
							".jsx",
							"/index.ts",
							"/index.tsx",
							"/index.js",
						].map((ext) => base + ext),
					)
					.filter((p) => sources.has(p)),
			);
			return paths.size === 1 ? [...paths][0] : undefined;
		};
		const program = ts.createProgram([...sources.keys()], options, {
			getSourceFile: (p) => sources.get(p),
			getDefaultLibFileName: () => "",
			writeFile: () => {},
			getCurrentDirectory: () => "",
			getDirectories: () => [],
			fileExists: (p) => sources.has(p),
			readFile: (p) => sources.get(p)?.text,
			getCanonicalFileName: (p) => p,
			useCaseSensitiveFileNames: () => true,
			getNewLine: () => "\n",
			resolveModuleNames: (names, path) =>
				names.map((name) => {
					const p = resolve(name, path);
					return p ? { resolvedFileName: p } : undefined;
				}),
		});
		const checker = program.getTypeChecker();
		const owner = (n: ts.Node) => {
			const f = n.getSourceFile();
			const offset = n.getStart(f);
			for (const c of files.get(f.fileName) ?? []) {
				const start = offsets.get(c.id) ?? 0;
				if (offset >= start && offset < start + c.content.length) return c;
			}
			return undefined;
		};
		for (const [path, list] of files) {
			if (performance.now() - begin > 10000 || this.edges.length >= 60000) {
				this.partial = true;
				break;
			}
			for (const c of list) {
				const parent = list.filter(
					(p) =>
						p.symbol &&
						p.symbol === c.parent &&
						p.id !== c.id &&
						["class", "function", "method"].includes(p.type),
				);
				if (parent.length === 1 && parent[0])
					add(parent[0].id, c.id, "contains", c, "parent symbol", "candidate");
				for (const m of c.content.matchAll(
					/\b(FROM|INSERT INTO|UPDATE|DELETE FROM)\s+(\w+)/gi,
				)) {
					const targets = tables.get(m[2]?.toLowerCase() ?? "") ?? [];
					if (targets.length === 1 && targets[0])
						add(
							c.id,
							targets[0].id,
							m[1]?.toUpperCase() === "FROM" ? "reads_data" : "writes_data",
							c,
							"SQL name",
							"candidate",
						);
				}
			}
			const file = sources.get(path);
			if (!file) continue;
			const visit = (n: ts.Node) => {
				if (this.edges.length >= 60000) {
					this.partial = true;
					return;
				}
				if (ts.isImportDeclaration(n) || ts.isExportDeclaration(n)) {
					const c = owner(n),
						spec = n.moduleSpecifier;
					if (c && spec && ts.isStringLiteral(spec)) {
						const p = resolve(spec.text, path);
						if (p && ts.isImportDeclaration(n)) {
							const bindings = n.importClause?.namedBindings;
							if (bindings && ts.isNamedImports(bindings))
								for (const item of bindings.elements) {
									const local = checker.getSymbolAtLocation(item.name);
									if (!local || !(local.flags & ts.SymbolFlags.Alias)) continue;
									const remote = checker.getAliasedSymbol(local);
									const declaration =
										remote.declarations?.length === 1
											? remote.declarations[0]
											: undefined;
									const target = declaration ? owner(declaration) : undefined;
									if (target?.symbol && target.symbol === remote.name)
										add(
											c.id,
											target.id,
											"imports",
											c,
											"TypeScript named binding",
										);
								}
						}
						add(
							c.id,
							p
								? node("file", p, files.get(p)?.[0] ?? c)
								: node("unresolved", spec.text, c),
							ts.isImportDeclaration(n) ? "imports" : "exports",
							c,
							"unique approved path",
							p ? "verified" : "unresolved",
						);
					}
				}
				if (ts.isCallExpression(n)) {
					const c = owner(n),
						expr = n.expression;
					if (c) {
						const symbol = ts.isIdentifier(expr)
							? checker.getSymbolAtLocation(expr)
							: undefined;
						const target =
							symbol && symbol.flags & ts.SymbolFlags.Alias
								? checker.getAliasedSymbol(symbol)
								: symbol;
						const d = target?.valueDeclaration;
						const dest =
							d &&
							((ts.isFunctionDeclaration(d) && d.body) ||
								(ts.isVariableDeclaration(d) &&
									d.initializer &&
									ts.isArrowFunction(d.initializer)))
								? owner(d)
								: undefined;
						const name = ts.isIdentifier(expr)
							? expr.text
							: ts.isPropertyAccessExpression(expr)
								? expr.name.text
								: "dynamic";
						if (
							dest &&
							d &&
							(ts.isFunctionDeclaration(d) || ts.isVariableDeclaration(d)) &&
							d.name?.getText() === dest.symbol &&
							target?.declarations?.length === 1
						)
							add(c.id, dest.id, "calls", c, "TypeScript symbol binding");
						else
							add(
								c.id,
								node("unresolved", name, c),
								"calls",
								c,
								"no unique static function",
								"unresolved",
							);
						if (
							ts.isPropertyAccessExpression(expr) &&
							["add", "take", "process", "publish"].includes(name) &&
							/queue/i.test(expr.expression.getText(file))
						) {
							add(
								c.id,
								node("queue", expr.expression.getText(file).slice(0, 100), c),
								["add", "publish"].includes(name)
									? "produces_job"
									: "consumes_job",
								c,
								"queue-like operation",
								"candidate",
							);
						}
					}
				}
				ts.forEachChild(n, visit);
			};
			visit(file);
			for (const s of file.statements) {
				if (
					ts.canHaveModifiers(s) &&
					ts
						.getModifiers(s)
						?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
				) {
					const c = owner(s);
					if (c)
						add(node("file", path, c), c.id, "exports", c, "export modifier");
				}
			}
		}
		this.ms = performance.now() - begin;
	}
	check(scope: string) {
		if (this.scope !== scope || this.generation !== this.index.generation)
			throw Error("Foreign or expired graph");
	}
	expand(ids: string[], q: Query, o: Expansion = {}) {
		this.check(q.scope);
		const { depth = 1, direction = "both", limit = 6, perSeed = 2 } = o;
		if (
			![depth, limit, perSeed].every(Number.isSafeInteger) ||
			depth < 1 ||
			depth > 3 ||
			(depth > 1 && !o.objective?.trim()) ||
			limit < 0 ||
			limit > 32 ||
			perSeed < 1 ||
			perSeed > 8 ||
			ids.length > 100 ||
			ids.some((id) => !this.chunks.has(id))
		)
			throw Error("Invalid graph traversal");
		if (!Number.isSafeInteger(q.budget ?? 1000) || (q.budget ?? 1000) < 0)
			throw Error("Invalid context budget");
		const seen = new Set(ids),
			out: { chunk: Chunk; edge: Edge; hop: number; seed: string }[] = [];
		let left = q.budget ?? 1000,
			visits = 0;
		for (const seed of ids) {
			const queue = [{ id: seed, hop: 0 }];
			let count = 0;
			for (const { id, hop } of queue) {
				if (hop >= depth) continue;
				const edges = [
					...(direction === "in" ? [] : (this.outgoing.get(id) ?? [])),
					...(direction === "out" ? [] : (this.incoming.get(id) ?? [])),
				];
				for (const edge of edges) {
					if (out.length >= limit || ++visits > 2048) return out;
					if (count >= perSeed) break;
					if (
						edge.status === "unresolved" ||
						(o.types && !o.types.includes(edge.type))
					)
						continue;
					const next = edge.from === id ? edge.to : edge.from,
						c = this.chunks.get(next);
					if (!c || seen.has(next) || !eligible(c, q) || c.tokens > left)
						continue;
					seen.add(next);
					count++;
					left -= c.tokens;
					out.push({ chunk: c, edge, hop: hop + 1, seed });
					queue.push({ id: next, hop: hop + 1 });
				}
			}
		}
		return out;
	}
	async search(engine: HybridIndex, q: Options, o: Expansion = {}) {
		this.check(q.scope);
		if (!engine.belongsTo(this.index)) throw Error("Foreign index");
		const initial = await engine.search(q);
		this.check(q.scope);
		const results = initial.results.slice(0, 3);
		let left = (q.budget ?? 4000) - results.reduce((s, c) => s + c.tokens, 0);
		const related = this.expand(
			results.map((c) => c.id),
			{ ...q, budget: Math.min(left, Math.floor((q.budget ?? 4000) * 0.35)) },
			{ ...o, limit: Math.min(o.limit ?? 2, 2) },
		);
		const merged: Chunk[] = [...results];
		for (const r of related) {
			if (merged.length >= (q.topK ?? 10)) break;
			merged.push(r.chunk);
			left -= r.chunk.tokens;
		}
		for (const c of initial.results.slice(3)) {
			if (merged.length >= (q.topK ?? 10)) break;
			if (c.tokens <= left && !merged.some((x) => x.id === c.id)) {
				merged.push(c);
				left -= c.tokens;
			}
		}
		return {
			...initial,
			initial: initial.results.map((c) => c.id),
			expanded: related
				.filter((r) => merged.includes(r.chunk))
				.map(({ chunk, ...r }) => ({ ...r, id: chunk.id })),
			results: merged.map((c, i) => ({ ...c, rank: i + 1 })),
		};
	}
}
