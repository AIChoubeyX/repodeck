import { createHash } from "node:crypto";
import { extname } from "node:path";
import ts from "typescript";
import { classify } from "./filter";
import { moduleName } from "./selection";

export const digest = (s: string | Buffer) =>
	createHash("sha256").update(s).digest("hex");
type Boundary = { symbol: string; parent: string; type: string };
export type Chunk = Boundary & {
	id: string;
	path: string;
	module: string;
	language: string;
	role: string;
	fileType: string;
	start: number;
	end: number;
	startColumn: number;
	endColumn: number;
	content: string;
	hash: string;
	imports: string[];
	references: string[];
	tokens: number;
	security: "local-only";
	coordinates: "source" | "notebook-code";
};
const windowSize = 2400;
function roleOf(path: string, body: string) {
	const c = classify(path);
	if (c?.doc) return "Documentation";
	if (c?.config) return "Configuration";
	if (
		/\b(?:test|spec|tests)\b/.test(path) ||
		/\b(?:describe|it|test)\s*\(['"]/.test(body)
	)
		return "Test";
	if (/\bnew Worker[<(]|\bprocessJob\(/.test(body)) return "Background worker";
	if (/\b(?:create|alter|drop) table/i.test(body) && path.endsWith(".sql"))
		return "Database migration";
	if (
		/\b(?:model \w+ \{|new Schema\(|create table)/i.test(body) &&
		!/\binsert into/i.test(body)
	)
		return "Database model";
	if (/\b(?:verifyIdToken|signInWith\w+|authenticate)\(/.test(body))
		return "Authentication";
	if (/\b\w+\.(?:get|post|delete|put|patch)\(\s*['"]\//i.test(body))
		return "API route";
	if (/\b\w*queue\.add\(/i.test(body)) return "Queue producer";
	if (/<\w+[\s/>]|useState\(/.test(body) && /[jt]sx$/.test(path))
		return "Frontend component";
	if (/\.fit\(|train_test_split/.test(body)) return "ML pipeline";
	if (/INSERT INTO|UPDATE \w+ SET|withTransaction\(|\.save\(/i.test(body))
		return "Business service";
	if (/fetch\(|axios\.|createTransport\(/.test(body)) return "Integration";
	if (
		/\.listen\(|__main__|createRoot\(/.test(body) ||
		(c?.entry && /main\(|render\(/.test(body))
	)
		return "Application entry";
	if (/function |def /.test(body) && /util|helper/.test(path)) return "Utility";
	return "Unknown";
}
export function partition(path: string, content: string) {
	const c = classify(path),
		language = c?.language ?? (c?.doc ? "Documentation" : "Configuration");
	const role = roleOf(path, content),
		module = moduleName(path),
		fileType = extname(path).slice(1);
	const bindings: { spec: string; remote: string; local: string }[] = [];
	const imports = new Set<string>(),
		exportNames = new Set<string>(),
		routes = new Set<string>();
	const lines = content.split("\n"),
		offsets = [0];
	for (const l of lines) offsets.push((offsets.at(-1) ?? 0) + l.length + 1);
	function position(offset: number) {
		let a = 0,
			b = lines.length;
		while (a + 1 < b) {
			const mid = (a + b) >> 1;
			if ((offsets[mid] ?? 0) <= offset) a = mid;
			else b = mid;
		}
		return { line: a + 1, column: offset - (offsets[a] ?? 0) + 1 };
	}
	const cuts = new Map<number, Boundary>();
	const cut = (offset: number, type: string, symbol = "", parent = "") =>
		cuts.set(offset, { type, symbol, parent });
	cut(0, c?.config ? "configuration" : "source");
	if (language === "TypeScript" || language === "JavaScript") {
		const file = ts.createSourceFile(
			path,
			content,
			ts.ScriptTarget.Latest,
			true,
		);
		function visit(node: ts.Node, parent = "") {
			const start = node.getStart(file);
			let name = parent;
			if (
				ts.isImportDeclaration(node) &&
				ts.isStringLiteral(node.moduleSpecifier)
			) {
				cut(start, "import");
				imports.add(node.moduleSpecifier.text);
				const named = node.importClause?.namedBindings;
				if (named && ts.isNamedImports(named))
					for (const item of named.elements)
						bindings.push({
							spec: node.moduleSpecifier.text,
							remote: item.propertyName?.text ?? item.name.text,
							local: item.name.text,
						});
			}
			if (ts.isCallExpression(node)) {
				const fn = node.expression.getText(file),
					arg = node.arguments[0];
				if (fn === "require" && arg && ts.isStringLiteral(arg))
					imports.add(arg.text);
				if (
					/\.(?:get|post|put|delete|patch|use)$/i.test(fn) &&
					arg &&
					ts.isStringLiteral(arg) &&
					arg.text.startsWith("/")
				) {
					name = (fn + " " + arg.text).slice(0, 180);
					routes.add(name);
					if (!parent) cut(start, "route", name);
				}
			}
			const exported =
				ts.canHaveModifiers(node) &&
				ts
					.getModifiers(node)
					?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
			if (
				ts.isClassDeclaration(node) ||
				ts.isFunctionDeclaration(node) ||
				ts.isMethodDeclaration(node) ||
				ts.isInterfaceDeclaration(node) ||
				ts.isTypeAliasDeclaration(node) ||
				ts.isVariableStatement(node)
			) {
				const variable = ts.isVariableStatement(node)
					? node.declarationList.declarations[0]
					: undefined;
				const id =
					(ts.isVariableStatement(node) ? variable?.name : node.name)
						?.getText(file)
						.slice(0, 120) ?? "default";
				if (exported) exportNames.add(id);
				if (
					!parent ||
					ts.isMethodDeclaration(node) ||
					(ts.isFunctionDeclaration(node) && node.getWidth(file) > windowSize)
				) {
					name = id;
					if (node.end < content.length) cut(node.end, "source", "", parent);
					cut(
						start,
						ts.isClassDeclaration(node)
							? "class"
							: ts.isMethodDeclaration(node)
								? "method"
								: ts.isFunctionDeclaration(node) ||
										(variable?.initializer &&
											ts.isArrowFunction(variable.initializer))
									? "function"
									: variable?.initializer &&
											ts.isObjectLiteralExpression(variable.initializer)
										? "configuration"
										: "declaration",
						id,
						parent,
					);
				}
			} else if (ts.isExpressionStatement(node) && !parent)
				cut(
					start,
					/\b(?:SELECT|INSERT INTO|CREATE TABLE|UPDATE|DELETE FROM)\b/i.test(
						node.getText(file),
					)
						? "query"
						: "statement",
				);
			if (ts.isBlock(node) && node.getWidth(file) > windowSize)
				for (const s of node.statements)
					cut(s.getStart(file), "part", name, name);
			ts.forEachChild(node, (x) => visit(x, name));
		}
		visit(file);
	} else {
		let inDefinition = false;
		for (const [i, l] of lines.entries()) {
			if (language === "Python" && inDefinition && /^\S/.test(l)) {
				cut(offsets[i] ?? 0, "statement");
				inDefinition = false;
			}
			const match = l.match(
				/^(?:async )?(?:def|class|fn|func|function)\s+(\w+)|^(?:CREATE|ALTER)\s+TABLE\s+(?:IF NOT EXISTS\s+)?(\w+)|^(#{1,6}\s+.+)/i,
			);
			if (match) inDefinition = true;
			if (match)
				cut(
					offsets[i] ?? 0,
					match[3] ? "section" : match[2] ? "schema" : "definition",
					(match[1] ?? match[2] ?? match[3] ?? "").slice(0, 120),
				);
			else if (
				/^if __name__|^(?:SELECT|INSERT INTO|UPDATE|DELETE FROM)\b/i.test(l)
			)
				cut(offsets[i] ?? 0, "statement");
		}
	}
	const chunks: Chunk[] = [];
	const relevantImports = [...imports]
		.filter((p) => p.length <= 240)
		.slice(0, 64);
	const starts = [...cuts.keys()].sort((a, b) => a - b);
	for (let i = 0; i < starts.length; i++) {
		const start = starts[i] ?? 0;
		const meta = cuts.get(start);
		if (!meta) continue;
		let limit = starts[i + 1] ?? content.length;
		if (meta.type === "part") {
			while (
				i + 1 < starts.length &&
				cuts.get(limit)?.type === "part" &&
				cuts.get(limit)?.parent === meta.parent &&
				(starts[i + 2] ?? content.length) - start <= windowSize
			) {
				i++;
				limit = starts[i + 1] ?? content.length;
			}
		}
		let a = start;
		while (a < limit) {
			let b = Math.min(a + windowSize, limit);
			if (b < limit) {
				const newline = content.lastIndexOf("\n", b - 1);
				if (newline > a) b = newline + 1;
				else if (/[\uD800-\uDBFF]/.test(content[b - 1] ?? "")) b--;
			}
			const text = content.slice(a, b);
			if (text.trim()) {
				if (chunks.length >= 12000) throw Error("Chunk limit");
				const first = position(a),
					last = position(b - 1),
					hash = digest(text);
				const references = Array.from(
					new Set(
						Array.from(
							text.matchAll(/\b(?:REFERENCES\s+(\w+)|(\w+)\s*\()/gi),
							(m) => m[1] ?? m[2] ?? "",
						),
					),
				).slice(0, 64);
				chunks.push({
					...meta,
					parent: a === start ? meta.parent : meta.symbol || meta.parent,
					id: digest(JSON.stringify([path, a, b, hash])),
					path,
					module,
					role,
					fileType,
					language,
					content: text,
					hash,
					start: first.line,
					end: last.line,
					startColumn: first.column,
					endColumn: last.column,
					imports: relevantImports,
					references,
					tokens: Math.ceil(Buffer.byteLength(text) / 3),
					security: "local-only",
					coordinates: path.endsWith(".ipynb") ? "notebook-code" : "source",
				});
			}
			a = b;
		}
	}
	return {
		path,
		module,
		language,
		role,
		fileType,
		imports: [...imports],
		bindings,
		exports: [...exportNames],
		routes: [...routes],
		chunks,
	};
}
