import {
	type Knowledge,
	knowledgeSchema,
	type Packet,
	relationalKnowledge,
} from "./knowledge";

// Shared by the CLI, project review and server. Interpret only approved evidence.
type Source = {
	name: string;
	findings: { title: string; path: string; line: number }[];
	coverage: { selected: number; total: number };
	metrics?: {
		investigation?: Packet;
		imports: string[];
		analyzed: number;
		warnings: string[];
	};
};
export const suspect =
	/ignore|instruction|assistant|prompt|previous|system message|execute command|reveal|guarantee|secure\b|scalab|production.ready|uptime|million|billion|percent|accuracy of|password|secret|credential|api.?key|token|private.?key|gsk_|gh[pousr]_|AIza|\bsk-|AKIA|[A-Za-z0-9_]{36,}/i;
const words = (s: string) =>
	s
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/[_-]/g, " ")
		.toLowerCase();
const actions =
	/^(?:add|archive|build|calculate|cancel|check|classify|clean|compute|convert|create|delete|detect|download|edit|evaluate|export|fetch|filter|find|generate|group|import|index|list|load|merge|normalize|parse|predict|process|read|record|remove|render|renew|report|resolve|run|save|schedule|search|send|show|sort|split|store|summarize|sync|train|transform|update|upload|validate|verify|write) [a-z][a-z ]+$/;
export const operations = [
	[/\b(?:pd|pandas)\.read_csv\(/, "Read observations from CSV", "pandas"],
	[/\.dropna\(/, "Exclude records with missing values", ""],
	[/\.fillna\(/, "Replace missing values", ""],
	[/\btrain_test_split\(/, "Separate training examples from held-out data", ""],
	[/\bStandardScaler\(/, "Standardize numerical inputs", ""],
	[/\.fit\(/, "Fit the model to training examples", ""],
	[/\.predict\(/, "Generate predictions from model inputs", ""],
	[
		/\b(?:accuracy_score|classification_report|mean_squared_error|f1_score)\(/,
		"Compare predictions with reference values",
		"",
	],
	[
		/\b(?:argparse\.ArgumentParser|process\.argv|sys\.argv|click\.command)\b/,
		"Accept command-line arguments",
		"CLI",
	],
	[/\bcsv\.(?:DictReader|reader)\(/, "Read rows from CSV input", "CSV"],
	[/\bcsv\.(?:DictWriter|writer)\(/, "Prepare tabular output as CSV", "CSV"],
	[/\b(?:json\.dump|JSON\.stringify)\(/, "Serialize results as JSON", "JSON"],
	[/\buseState[(<]/, "Keep local state in the interface", "React"],
	[/\bfetch\(/, "Request data over HTTP", "HTTP"],
	[
		/\b(?:INSERT INTO|UPDATE \w+ SET|DELETE FROM)\s+\w+/i,
		"Write records using SQL",
		"SQL",
	],
	[/\bSELECT .+ FROM \w+/i, "Read records using SQL", "SQL"],
	[
		/\b(?:describe|it|test)\s*\(|\bdef test_/,
		"Define automated test cases",
		"Tests",
	],
] as const;
const aliases = new Map<string, [string, string]>([
	["Calls model fit", [operations[5][1], ""]],
	["Calls model prediction", [operations[6][1], ""]],
	["Splits training and test data", [operations[3][1], ""]],
	["Executes a SQL operation", ["Query the database using SQL", "SQL"]],
	["Returns JSX markup", ["Render the interface with JSX", "JSX"]],
	[
		"Creates an Express application",
		["Initialize an Express HTTP application", "Express"],
	],
]);
function interpret(p: Source) {
	const evidence = p.findings
		.map((f, i) => ({ ...f, id: `f${i}` }))
		.filter((f) => !suspect.test(`${f.title} ${f.path}`));
	type Ref = (typeof evidence)[number];
	const claim = (f: Ref, text: string, role: string) => ({
		text,
		role,
		id: f.id,
		path: f.path,
		status: "implemented" as const,
	});
	const docs = evidence.filter(
		(f) =>
			/^Doc \w+: /.test(f.title) &&
			/(?:readme\b|\.(?:mdx?|rst|adoc)$)/i.test(f.path),
	);
	const code = evidence.filter(
		(f) =>
			!/(?:^|\/)(?:dist|generated|vendor|build|node_modules)\/|\.generated\.|\.min\.|(?:^|\/)readme\b|\.(?:mdx?|rst|adoc|json|lock|txt|yaml|yml)$/i.test(
				f.path,
			),
	);
	const tests = code.filter(
		(f) =>
			/(?:^|[./_])(?:spec|tests?)(?:[./_]|$)/i.test(f.path) &&
			f.title === "Define automated test cases",
	);
	const features: ReturnType<typeof claim>[] = [],
		methods: typeof features = [],
		stack: typeof features = [];
	const add = (list: typeof features, c: ReturnType<typeof claim>) => {
		if (!list.some((a) => a.text.toLowerCase() === c.text.toLowerCase()))
			list.push(c);
	};
	const verbs: Record<string, string> = {
		GET: "Retrieve",
		POST: "Submit",
		PATCH: "Update",
		PUT: "Replace",
		DELETE: "Delete",
	};
	for (const f of code) {
		if (/(?:^|[./_])(?:spec|tests?)(?:[./_]|$)/i.test(f.path)) continue;
		const route =
			/^(GET|POST|PATCH|PUT|DELETE) \/(?!health|status|ping|hello|example)([\w/-]+)/.exec(
				f.title,
			);
		const symbol = words(f.title.replace(/^Declares /, ""));
		if (route) {
			const object = words(
				(route[2] ?? "")
					.split("/")
					.filter((x) => x && !/^(api|v\d+)$/.test(x))
					.join(" / "),
			);
			if (object)
				add(
					features,
					claim(f, `${verbs[route[1] ?? ""]} ${object} via ${route[1]}`, "API"),
				);
		} else if (
			f.title.startsWith("Declares ") &&
			actions.test(symbol) &&
			!/\b(?:page|app|hello world|example|component|solution)$/.test(symbol)
		)
			add(
				features,
				claim(f, symbol.charAt(0).toUpperCase() + symbol.slice(1), "operation"),
			);
		if (
			/^(?:(?:Match|Group) rows by [a-zA-Z_]{2,24}|Evaluate with (?:mean squared error|f1 score|accuracy score)|Estimate the target with linear regression)$/.test(
				f.title,
			)
		)
			add(methods, claim(f, f.title.replaceAll("_", " "), "method"));
		const op = operations.find((o) => o[1] === f.title);
		const method = op ? [op[1], op[2]] : aliases.get(f.title);
		if (method) {
			const [text, tech] = method;
			add(methods, claim(f, text, tech || "processing"));
			if (tech && tech !== "Tests")
				add(
					stack,
					claim(
						f,
						`${tech} — ${text.charAt(0).toLowerCase()}${text.slice(1)}`,
						tech,
					),
				);
		}
	}
	const has = (role: string) => methods.some((m) => m.role === role);
	const api = features.some((f) => f.role === "API") || has("Express");
	const ui = has("JSX") || has("React");
	const ml =
		methods.some((m) => m.text === operations[5][1]) &&
		methods.some((m) => /predictions|held-out/.test(m.text));
	const category = ml
		? "AI/ML project"
		: api && ui
			? "Full-stack application"
			: api
				? "Backend application"
				: has("CLI")
					? "CLI application"
					: ui
						? "Frontend application"
						: code.some((f) => /\.ipynb$/.test(f.path))
							? "Research software"
							: code.some((f) => /(?:lib\/|index\.|sdk\/)/.test(f.path))
								? "Library or SDK"
								: "Automation tool";
	const all = [...features, ...methods];
	const modules = [...new Set(all.map((f) => f.path))];
	const imports = [...new Set(p.metrics?.imports ?? [])].filter((s) => {
		const [a = "", b = ""] = s.split(" -> ");
		return a !== b && modules.includes(a) && modules.includes(b);
	});
	const meaningful = features.filter(
		(f) =>
			methods.some((m) => m.path === f.path) ||
			imports.some((i) => i.split(" -> ").includes(f.path)) ||
			features.some((g) => g !== f && g.path === f.path && g.role === "API"),
	);
	const exercises = code.filter((f) =>
		/two.?sum|binary.?search|reverse.?list|palindrome|leetcode|(?:^|\/)(?:exercises?|solutions?|dsa)\//i.test(
			`${f.path} ${f.title}`,
		),
	);
	const blocked =
		!code.length ||
		(!api && !ml && !has("CLI") && exercises.length >= 2) ||
		(code.some(
			(f) => f.title === "Framework starter" || f.title === "Hello World",
		) &&
			!meaningful.length);
	const status = blocked
		? "ineligible"
		: ml ||
				(meaningful.length > 0 && all.length >= 3) ||
				(features.length >= 2 && imports.length) ||
				features.some(
					(f) =>
						f.role === "API" &&
						methods.some((m) => m.role === "SQL" && m.path === f.path),
				)
			? "eligible"
			: "insufficient evidence";
	const reason = blocked
		? "Only examples, exercises or no usable implementation were found."
		: status === "eligible"
			? "Related operations share implementation evidence."
			: "No coherent workflow could be confirmed from the selected code.";
	const eligibility = {
		status,
		category: blocked ? "Unknown" : category,
		confidence: status === "eligible" && all.length >= 5 ? "higher" : "limited",
		reason,
		evidence: all.map((f) => f.id),
		action:
			status === "eligible"
				? "Review the inferred scope and source references."
				: "Review the selected files. Run repodeck init in a single application with its entry point and core logic.",
	};
	const documentation = docs.map((f) => {
		const [key, ...rest] = f.title.slice(4).split(": "),
			text = rest.join(": ");
		const singular = (v: string) =>
			v
				.toLowerCase()
				.replace(/s\b/g, "")
				.replace(/[^a-z ]/g, " ")
				.trim();
		const match = all.find((c) => singular(c.text) === singular(text));
		return {
			key,
			text,
			id: f.id,
			status:
				key === "planned"
					? "planned"
					: match
						? "implemented"
						: /\d+ users|production ready/i.test(text)
							? "unsupported"
							: "documented but unverified",
			support: match?.id,
		};
	});
	// Prefer domain actions to transport-level aliases of the same operation.
	const rank = (t: string) =>
		/^(Record|Create|Summarize|Filter|Predict)/.test(t)
			? 0
			: /^(List|Search|Calculate)/.test(t)
				? 1
				: 3;
	features.sort(
		(a, b) =>
			Number(a.role === "API") - Number(b.role === "API") ||
			rank(a.text) - rank(b.text),
	);
	for (const f of features) {
		if (
			f.role === "operation" &&
			/^(?:Record|Create|Save|Delete) [a-z]+$/.test(f.text) &&
			!f.text.endsWith("s")
		)
			f.text = f.text.replace(" ", " a ");
	}
	const focus = features
		.slice(0, 2)
		.map((f) => f.text.replace(/ via [A-Z]+$/, "").toLowerCase())
		.join(" and ");
	const purpose = focus
		? `${category} to ${focus}`
		: ml
			? "Train a model and generate or evaluate predictions"
			: "Purpose unknown";
	return {
		version: 1,
		name: p.name,
		category: eligibility.category,
		eligibility,
		evidence,
		documentation,
		purpose,
		purposeEvidence: (focus ? features : methods).slice(0, 2).map((f) => f.id),
		problem: documentation.find((d) => d.key === "problem") ?? null,
		objectives: features.slice(0, 3),
		features,
		methods,
		stack,
		modules,
		imports,
		workflows: meaningful,
		dataFlow: methods.filter((m) =>
			/input|output|records|rows|predictions/.test(m.text),
		),
		highlights: methods.filter((m) => m.role === "processing"),
		tests,
		strengths: tests.length ? ["Automated test cases are present"] : [],
		limitations: [
			...(p.metrics?.warnings ?? []),
			"Runtime results have not been verified",
		],
		future: documentation.filter((d) => d.key === "planned"),
		coverage: p.coverage,
		analyzed: p.metrics?.analyzed ?? p.coverage.selected,
	};
}

export function intelligence(p: Source) {
	const base = interpret(p),
		packet = p.metrics?.investigation;
	const linked =
		packet && base.eligibility.status !== "ineligible"
			? relationalKnowledge(p.name, packet)
			: null;
	if (linked) {
		const features = linked.capabilities.map((c) => {
			const ref = linked.evidence.find((e) => e.id === c.refs[0]);
			if (!ref) throw Error("Missing capability evidence");
			return {
				text: c.text,
				id: ref.id,
				path: ref.path,
				role: "operation",
				status: "implemented" as const,
			};
		});
		const eligibility = {
			...base.eligibility,
			category: linked.category,
			status:
				linked.status === "complete" ? "eligible" : "insufficient evidence",
			reason:
				"Related database writes and processing steps establish a shared workflow.",
			evidence: linked.purpose.refs,
		};
		return {
			...base,
			category: linked.category,
			eligibility,
			purpose: linked.purpose.text,
			purposeEvidence: linked.purpose.refs,
			features,
			methods: [],
			modules: linked.modules.map((m) => m.name),
			imports: linked.relationships.map((e) => e.from + " → " + e.to),
			evidence: linked.evidence,
			limitations: linked.limitations,
			knowledge: linked,
		};
	}
	// Preserve small projects and pre-V2 transfers. Never infer business purpose from
	// an isolated UI or infrastructure helper when there is no coherent action.
	const useful = base.features.filter(
		(x) =>
			!/\b(?:router|middleware|provider|client|component|handler|adapter|pool|context|page|hook|layout|config|environment)\b/i.test(
				x.text,
			),
	);
	const ml = base.category === "AI/ML project";
	const actions = useful.length ? useful : base.features;
	const claim = (x: { id: string; text: string }) => ({
		text: x.text,
		refs: [x.id],
	});
	const meaningful = ml || useful.length > 0;
	const status =
		base.eligibility.status !== "eligible"
			? "failed"
			: meaningful
				? "complete"
				: "partial";
	const fallback = base.purposeEvidence[0] ?? base.evidence[0]?.id;
	if (!fallback || status === "failed")
		return { ...base, knowledge: null as Knowledge | null };
	const focus = actions.slice(0, 2);
	const purpose =
		useful.length && useful.length < base.features.length
			? base.category +
				" to " +
				focus
					.map((v) => v.text.replace(/ via [A-Z]+$/, "").toLowerCase())
					.join(" and ")
			: base.purpose;
	const refs = focus.length ? focus.map((x) => x.id) : base.purposeEvidence;
	const steps = base.methods
		.slice()
		.sort((a, b) =>
			ml
				? (base.evidence.find((e) => e.id === a.id)?.line ?? 0) -
					(base.evidence.find((e) => e.id === b.id)?.line ?? 0)
				: 0,
		);
	const modules = base.modules.flatMap((path) => {
		const x = [...actions, ...steps].find((c) => c.path === path);
		return x ? [{ name: path, type: x.role, ...claim(x) }] : [];
	});
	const evidence = base.evidence.map((e) => ({ ...e, end: e.line }));
	const relationships = base.imports.flatMap((s) => {
		const [from, to] = s.split(" -> ");
		const edge = packet?.facts.find(
			(f) => f.kind === "import" && f.path === from && f.value === to,
		);
		if (
			!edge ||
			!from ||
			!to ||
			![from, to].every((p) => modules.some((m) => m.name === p))
		)
			return [];
		evidence.push({
			id: edge.id,
			title: "Local dependency",
			path: from,
			line: edge.line,
			end: edge.end,
		});
		return [
			{
				from,
				to,
				text: "Imports a local dependency",
				refs: [edge.id],
				confirmed: true,
			},
		];
	});
	const knowledge = knowledgeSchema.parse({
		version: 2,
		name: p.name,
		category: base.category,
		purpose: { text: purpose, refs },
		problem:
			base.problem?.status === "implemented" ? claim(base.problem) : null,
		users: null,
		objectives: focus.map(claim),
		capabilities: (ml ? steps : actions).map(claim),
		stack: base.stack.map(claim),
		modules,
		relationships,
		workflow: (steps.length ? steps : actions).map(claim),
		entities: base.evidence
			.filter((e) => e.title.startsWith("Schema:"))
			.map((e) => ({ text: e.title.slice(7).trim(), refs: [e.id] })),
		integrations: [],
		implementation: steps.map(claim),
		strengths: [],
		limitations: base.limitations,
		questions: relationships.length
			? []
			: ["How do these operations connect at runtime?"],
		documentation: base.documentation
			.map((x) => ({ text: x.text || "Unverified", refs: [x.id] }))
			.filter((x) => x.text.length > 1),
		evidence,
		coverage: packet?.coverage ?? {
			discovered: p.coverage.total,
			indexed: 0,
			retrieved: p.coverage.selected,
			analyzed: base.analyzed,
		},
		status,
	});
	return {
		...base,
		purpose,
		purposeEvidence: refs,
		features: actions,
		knowledge,
	};
}
