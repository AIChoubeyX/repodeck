import { posix } from "node:path";
import ts from "typescript";
import type { Chunk, Ref } from "./schema";

// Only single-chunk JS/TS modules in this request. Never read import paths.
export function linkEvidence(chunks: Chunk[], refs: Map<string, Ref>) {
	const files = new Map<string, ts.SourceFile>();
	for (const c of chunks) {
		if (
			c.startLine !== 1 ||
			!/\.[jt]sx?$/.test(c.path) ||
			files.size >= 64 ||
			chunks.some((x) => x !== c && x.path === c.path)
		)
			continue;
		files.set(
			c.path,
			ts.createSourceFile(c.path, c.content, ts.ScriptTarget.Latest, true),
		);
	}
	const links = new Map<string, Set<string>>();
	for (const [path, file] of files) {
		const bindings = new Map<string, { file: ts.SourceFile; node: ts.Node }>();
		function declare(f: ts.SourceFile, exported: boolean) {
			const names = new Map<string, ts.Node>();
			for (const s of f.statements) {
				if (
					exported &&
					!(
						ts.canHaveModifiers(s) &&
						ts
							.getModifiers(s)
							?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword)
					)
				)
					continue;
				if (ts.isFunctionDeclaration(s) && s.name)
					names.set(s.name.text, s.name);
				if (
					ts.isVariableStatement(s) &&
					s.declarationList.flags & ts.NodeFlags.Const
				)
					for (const d of s.declarationList.declarations)
						if (ts.isIdentifier(d.name) && d.initializer)
							names.set(d.name.text, d.name);
			}
			return names;
		}
		for (const [key, node] of declare(file, false))
			bindings.set(key, { file, node });
		for (const s of file.statements) {
			if (
				!ts.isImportDeclaration(s) ||
				!ts.isStringLiteral(s.moduleSpecifier) ||
				!s.moduleSpecifier.text.startsWith(".") ||
				s.importClause?.isTypeOnly
			)
				continue;
			const names = s.importClause?.namedBindings;
			if (!names || !ts.isNamedImports(names)) continue;
			const base = posix.join(posix.dirname(path), s.moduleSpecifier.text);
			const candidates = [
				base,
				`${base}.ts`,
				`${base}.tsx`,
				`${base}.js`,
				`${base}.jsx`,
				`${base}/index.ts`,
				`${base}/index.js`,
			].filter((p) => files.has(p));
			const other =
				candidates.length === 1 ? files.get(candidates[0] ?? "") : undefined;
			if (!other) continue;
			const exported = declare(other, true);
			for (const n of names.elements) {
				const node = exported.get((n.propertyName ?? n.name).text);
				if (node && !n.isTypeOnly)
					bindings.set(n.name.text, { file: other, node });
			}
		}
		const ids = (f: ts.SourceFile, n: ts.Node) => {
			const line = f.getLineAndCharacterOfPosition(n.getStart(f)).line + 1;
			return [...refs]
				.filter(
					([, r]) =>
						r.path === f.fileName && r.startLine <= line && line <= r.endLine,
				)
				.map(([id]) => id);
		};
		function connect(a: string, b: string) {
			if (a === b) return;
			const set = links.get(a) ?? new Set<string>();
			if (set.size < 6) set.add(b);
			links.set(a, set);
		}
		function visit(n: ts.Node) {
			if (ts.isImportDeclaration(n)) return;
			if (ts.isIdentifier(n)) {
				const decl = bindings.get(n.text);
				if (
					decl &&
					decl.node !== n &&
					!(ts.isPropertyAccessExpression(n.parent) && n.parent.name === n)
				) {
					for (const a of ids(file, n))
						for (const b of ids(decl.file, decl.node)) connect(a, b);
				}
			}
			if (
				ts.isCallExpression(n) &&
				ts.isPropertyAccessExpression(n.expression) &&
				/^(get|post|patch|put|delete)$/.test(n.expression.name.text)
			) {
				const start = ids(file, n)[0];
				const end = file.getLineAndCharacterOfPosition(n.end).line + 1;
				if (start)
					for (const [id, r] of refs)
						if (
							r.path === path &&
							r.startLine <= end &&
							r.endLine >= (refs.get(start)?.startLine ?? 1)
						) {
							connect(id, start);
							connect(start, id);
						}
			}
			ts.forEachChild(n, visit);
		}
		visit(file);
	}
	return links;
}
