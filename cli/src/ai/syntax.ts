import { spawnSync } from "node:child_process";
import { dirname, isAbsolute } from "node:path";
import ts from "typescript";
import type { Fact } from "./facts";
import type { Chunk } from "./schema";

type Add = (
	kind: Fact["kind"],
	name: string,
	start: number,
	end: number,
) => void;
export function syntax(c: Chunk, add: Add) {
	if (c.language === "Python") return python(c, add);
	if (c.language !== "TypeScript" && c.language !== "JavaScript") return;
	const file = ts.createSourceFile(
		c.path,
		c.content,
		ts.ScriptTarget.Latest,
		true,
	);
	const line = (pos: number) =>
		file.getLineAndCharacterOfPosition(pos).line + c.startLine;
	const display = (node: ts.Node) =>
		node.getText(file).replace(/\s+/g, " ").slice(0, 135);
	function visit(node: ts.Node) {
		const emit = (kind: Fact["kind"], name: string) =>
			add(kind, name, line(node.getStart(file)), line(node.end));
		if (ts.isImportDeclaration(node))
			emit("import", display(node.moduleSpecifier));
		if (
			ts.isFunctionDeclaration(node) ||
			ts.isMethodDeclaration(node) ||
			ts.isClassDeclaration(node)
		)
			emit("symbol", node.name?.getText(file) ?? "default export");
		if (ts.isVariableDeclaration(node) && node.initializer) {
			const init = node.initializer;
			if (ts.isArrowFunction(init) || ts.isFunctionExpression(init))
				emit("symbol", display(node.name));
			if (ts.isArrayLiteralExpression(init) && init.elements.length)
				emit(
					"behavior",
					`Local array ${display(node.name)} with ${init.elements.length} entries`,
				);
		}
		if (ts.isIfStatement(node)) {
			const guard = display(node.expression);
			const effect = display(node.thenStatement);
			const check = /\b(?:isInteger|isSafeInteger)\(/.test(guard)
				? "Integer validation"
				: "Conditional";
			emit("behavior", `${check}: if ${guard} then ${effect.slice(0, 44)}`);
			if (/\.has\(/.test(guard) && /return .*\.get\(/.test(effect))
				emit("behavior", `Reuses a cached value when ${guard} via ${effect}`);
		}
		if (ts.isConditionalExpression(node))
			emit(
				"behavior",
				`Chooses by ${display(node.condition)}: ${display(node.whenTrue)} or ${display(node.whenFalse)}`,
			);
		if (ts.isThrowStatement(node) || ts.isCatchClause(node))
			emit("behavior", `Error path: ${display(node)}`);
		if (ts.isCallExpression(node)) {
			const fn = display(node.expression);
			const arg = node.arguments[0];
			if (fn === "require" && arg && ts.isStringLiteral(arg))
				emit("import", arg.text);
			const route = fn.match(
				/^(?:app|api|router|server)\.(get|post|put|patch|delete)$/i,
			);
			if (
				route &&
				arg &&
				ts.isStringLiteral(arg) &&
				arg.text.startsWith("/") &&
				node.arguments.length > 1
			)
				emit("route", `${route[1]?.toUpperCase()} ${arg.text}`);
			if (fn === "express") emit("behavior", "Creates an Express application");
			if (fn.endsWith(".filter") && arg)
				emit("behavior", `Filters collection by ${display(arg)}`);
			if (
				/\.(includes|startsWith|endsWith)\s*$/.test(fn) &&
				/\.to(Lower|Upper)Case\(/.test(fn) &&
				arg &&
				/\.to(Lower|Upper)Case\(/.test(display(arg))
			)
				emit("behavior", `Case-normalized text comparison: ${display(node)}`);
			if (/\.sendStatus$|\.status$/.test(fn) && arg && ts.isNumericLiteral(arg))
				emit("behavior", `HTTP status ${arg.text}`);
			if (
				/\.(prepare|query|execute|run|get|all)$/.test(fn) &&
				arg &&
				ts.isStringLiteralLike(arg) &&
				/^\s*(select|insert|delete|update|create)\b/i.test(arg.text)
			) {
				const bind = /\?|\$\d+|:\w+/.test(arg.text);
				const operation = arg.text.trim().split(/\s/)[0]?.toUpperCase();
				emit(
					"behavior",
					`${(bind ? "Parameterized SQL " : "SQL ") + operation}: ${arg.text.slice(0, 100)}`,
				);
			}
			if (fn.endsWith(".set") && node.arguments.length === 2)
				emit("behavior", `Updates ${display(node)}`);
		}
		if (ts.isJsxElement(node) || ts.isJsxSelfClosingElement(node)) {
			if (
				ts.isReturnStatement(node.parent) ||
				ts.isArrowFunction(node.parent) ||
				ts.isParenthesizedExpression(node.parent)
			)
				emit("behavior", "Returns JSX markup");
			if (
				ts.isJsxSelfClosingElement(node) &&
				/type=["']checkbox/.test(display(node)) &&
				/onChange/.test(display(node))
			)
				emit("behavior", `Checkbox change handler: ${display(node)}`);
		}
		ts.forEachChild(node, visit);
	}
	visit(file);
	return true;
}

// Parse stdin only. Never start an interpreter located through the scan directory.
const script = `
import ast,json,sys
out=[]
tree=ast.parse(sys.stdin.read())
assigned=set()
for n in ast.walk(tree):
    kind="behavior"
    if isinstance(n,ast.Assign) and isinstance(n.value,ast.Call) and (ast.unparse(n.value.func).endswith(("train_test_split","make_pipeline","read_csv")) or ast.unparse(n.value.func).startswith("load_")):
        assigned.add(n.value)
        name=ast.unparse(n)
    elif isinstance(n,(ast.FunctionDef,ast.AsyncFunctionDef,ast.ClassDef)):
        kind="symbol"
        name=n.name
    elif isinstance(n,(ast.Import,ast.ImportFrom)):
        kind="import"
        name=ast.unparse(n)
    elif isinstance(n,ast.Call):
        if n in assigned: continue
        fn=ast.unparse(n.func)
        if fn.endswith((".get",".post",".put",".delete",".patch",".route")) and n.args and isinstance(n.args[0],ast.Constant) and str(n.args[0].value).startswith("/") and fn.split(".")[0] in ("app","api","router"):
            kind="route"
            name=fn.split(".")[-1].upper()+" "+str(n.args[0].value)
        elif fn.endswith(".fit"):
            out.append([kind,"Calls a model fit method",n.lineno,n.end_lineno])
            name=ast.unparse(n)
        elif fn=="st.title": name="Displays a Streamlit title"
        elif fn.endswith(("train_test_split","make_pipeline","Pipeline","StandardScaler",".score",".predict",".transform",".fit_transform",".execute","read_csv")):
            name=ast.unparse(n)
        else: continue
    elif isinstance(n,(ast.If,ast.IfExp)): name="Conditional: "+ast.unparse(n.test)
    elif isinstance(n,(ast.Raise,ast.ExceptHandler)): name="Error path: "+ast.unparse(n)
    else: continue
    out.append([kind,name[:180],n.lineno,n.end_lineno])
print(json.dumps(out))
`;
function python(c: Chunk, add: Add) {
	const exe = process.env.REPODECK_PYTHON;
	if (
		!exe ||
		!isAbsolute(exe) ||
		!/[\\/]python(?:3(?:\.\d+)?)?(?:\.exe)?$/i.test(exe)
	)
		return false;
	const r = spawnSync(exe, ["-I", "-S", "-X", "utf8", "-c", script], {
		cwd: dirname(exe),
		input: c.content,
		encoding: "utf8",
		timeout: 2500,
		windowsHide: true,
		maxBuffer: 524288,
	});
	if (r.error || r.status !== 0) return false;
	for (const [kind, text, start, end] of JSON.parse(r.stdout))
		add(kind, text, c.startLine + start - 1, c.startLine + end - 1);
	return true;
}
