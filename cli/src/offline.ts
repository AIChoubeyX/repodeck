import { type Chunk, digest } from "./chunks";
import { operations } from "./semantic";
import {
	assess,
	keywords,
	type Registry,
	type Request,
	request,
	schemaPattern,
} from "./tools";

export const goals = {
	identity: "project name overview",
	purpose: "purpose overview application",
	problem: "problem motivation",
	users: "users audience",
	capabilities: "features operations",
	entry: "main listen argv",
	components: "module service application",
	communication: "fetch request client",
	workflows: "process create save",
	integrations: "client fetch external",
	security: "authenticate verify session",
	reliability: "catch error retry",
	strengths: "validation tests",
	limitations: "limitations todo unsupported",
	storage: "database schema select insert",
	routes: "route endpoint",
	services: "service handler",
	background: "queue worker process consume",
	loading: "load read csv",
	preprocessing: "clean transform preprocessing",
	features: "columns features",
	selection: "model estimator",
	training: "train fit",
	evaluation: "score metrics error",
	inference: "predict inference",
	interface: "interface render input",
};
type Topic = keyof typeof goals;
type Status =
	| "supported"
	| "partial"
	| "contradictory"
	| "insufficient"
	| "not applicable"
	| "unknown";
type Claim = { topic: Topic; text: string; refs: string[] };
const caps = {
	rounds: 24,
	calls: 24,
	chunks: 40,
	graph: 8,
	tokens: 8000,
	ms: 30000,
	requests: 4,
	input: 12000,
	output: 3000,
};
export type Limits = Partial<typeof caps>;
type Step = { topic: Topic; action: Request; corrective?: boolean };
export type DecisionProvider = {
	// Trusted adapter declares a hard per-decision envelope before any future inference.
	readonly envelope?: { input: number; output: number };
	next: (
		view: {
			objective: string;
			remaining: typeof caps;
			seen: string[];
			pending: Step[];
		},
		signal: AbortSignal,
	) => Promise<Step | undefined>;
};
const deterministic: DecisionProvider = {
	async next(view) {
		return view.pending[0];
	},
};
function plan(all: Chunk[], scope: string, query?: string) {
	const ml = all.some((c) =>
		/\.(fit|predict)\(|train_test_split|load_model\(/.test(c.content),
	);
	const backend = all.some((c) => c.type === "route");
	const storage = all.some((c) => schemaPattern.test(c.content));
	const jobs = all.some((c) =>
		/queue\.|new Worker|setInterval\(/i.test(c.content),
	);
	const topics: Topic[] = [
		"identity",
		"purpose",
		"capabilities",
		"entry",
		"components",
		"workflows",
	];
	if (backend) topics.push("routes", "services");
	if (storage) topics.push("storage");
	if (jobs) topics.push("background");
	if (ml)
		topics.push(
			"loading",
			"preprocessing",
			"features",
			"selection",
			"training",
			"evaluation",
			"inference",
			"interface",
		);
	topics.push(
		"communication",
		"integrations",
		"security",
		"reliability",
		"problem",
		"users",
		"strengths",
		"limitations",
	);
	const pending: Step[] = query
		? [
				{
					topic: "purpose",
					action: {
						scope,
						tool: "search_code",
						text: query,
						mode: "hybrid",
						limit: 10,
					},
				},
			]
		: topics.map((topic) => ({
				topic,
				action:
					topic === "identity"
						? { scope, tool: "get_repository_overview", limit: 4 }
						: topic === "routes"
							? { scope, tool: "inspect_routes" }
							: topic === "storage"
								? { scope, tool: "inspect_schema" }
								: { scope, tool: "search_code", text: goals[topic], limit: 3 },
			}));
	return {
		topics,
		pending,
		category: ml
			? "ML indicators"
			: backend
				? "HTTP indicators"
				: jobs
					? "background processing indicators"
					: "undetermined",
	};
}
function knowledge(
	registry: Registry,
	list: Chunk[],
	topics: Topic[],
	category: string,
) {
	const ids = new Set(list.map((c) => c.id));
	const verified = registry.graph.edges.filter(
		(e) =>
			e.status === "verified" &&
			e.type === "calls" &&
			ids.has(e.from) &&
			ids.has(e.to) &&
			e.from !== e.to,
	);
	const claims: Claim[] = [],
		candidates: Claim[] = [],
		contradictions: Claim[] = [];
	const technology = new Set<string>();
	const technologyRefs = new Map<string, Set<string>>();
	function observe(name: string, id: string) {
		technology.add(name);
		const refs = technologyRefs.get(name) ?? new Set<string>();
		refs.add(id);
		technologyRefs.set(name, refs);
	}
	for (const c of list) {
		observe(c.language, c.id);
		const add = (topic: Topic, text: string) =>
			claims.push({ topic, text, refs: [c.id] });
		if (c.role === "Documentation") {
			candidates.push({
				topic: c.start === 1 ? "identity" : "purpose",
				text:
					"Documentation excerpt (unverified): " +
					c.content.trim().slice(0, 160),
				refs: [c.id],
			});
			continue;
		}
		if (c.role === "Test" || c.role === "Configuration") continue;
		if (c.type === "schema" || /CREATE TABLE/i.test(c.content))
			add("storage", "A table definition occurs in the source");
		if (c.type === "import" && c.imports.some((p) => !p.startsWith(".")))
			candidates.push({
				topic: "integrations",
				text: "External import declaration. Runtime integration unverified.",
				refs: [c.id],
			});
		if (c.type === "route")
			add("routes", "An HTTP-style registration specifies " + c.symbol);
		if (c.type === "function" || c.type === "definition")
			add("components", "The source defines " + c.symbol);
		if (/\.listen\(|if __name__|process\.argv/.test(c.content))
			add("entry", "Source includes an entry point or invocation marker");
		if (/\.take\(|\.process\(|new Worker/.test(c.content))
			add("background", "Source contains a task consumption pattern");
		if (/throw new |\bexcept\b|\bcatch\s*[({]/.test(c.content))
			add("reliability", "Source includes an explicit error path");
		if (/verify(IdToken|SessionCookie)\(/.test(c.content))
			add("security", "Source calls an identity verification operation");
		for (const [re, description, tech] of operations) {
			if (!re.test(c.content)) continue;
			if (tech) observe(tech, c.id);
			const topic: Topic =
				tech === "SQL"
					? "storage"
					: tech === "HTTP"
						? "communication"
						: tech === "pandas"
							? "loading"
							: /Fit the/.test(description)
								? "training"
								: /Compare predictions/.test(description)
									? "evaluation"
									: /Generate predictions/.test(description)
										? "inference"
										: /missing values|Standardize/.test(description)
											? "preprocessing"
											: "capabilities";
			candidates.push({ topic, text: description, refs: [c.id] });
		}
	}
	for (const e of verified) {
		const target = registry.graph.chunks.get(e.to);
		claims.push({
			topic: "workflows",
			text:
				"The implementation in " +
				e.path +
				" calls " +
				target?.symbol +
				" in " +
				target?.path,
			refs: [e.from, e.to],
		});
	}
	for (const c of list.filter((c) => c.role === "Documentation")) {
		for (const route of list.filter((r) => r.type === "route")) {
			const path = route.symbol.split(" ").at(-1);
			if (
				path &&
				c.content
					.split("\n")
					.some(
						(line) =>
							/not implemented|unsupported|disabled/i.test(line) &&
							line.includes(path),
					)
			)
				contradictions.push({
					topic: "routes",
					text: "Documentation questions a registered route. Runtime availability unknown.",
					refs: [c.id, route.id],
				});
		}
	}
	return projectKnowledge({
		topics,
		category,
		claims,
		candidates,
		contradictions,
		verified,
		technology: [...technology].map((name) => ({
			name,
			refs: [...(technologyRefs.get(name) ?? [])],
		})),
	});
}

export function projectKnowledge({
	topics,
	category,
	claims,
	candidates,
	contradictions,
	verified,
	technology,
	coreSupported,
}: {
	topics: Topic[];
	category: string;
	claims: Claim[];
	candidates: Claim[];
	contradictions: Claim[];
	verified: Registry["graph"]["edges"];
	technology: { name: string; refs: string[] }[];
	coreSupported?: boolean;
}) {
	const statuses = {} as Record<Topic, Status>;
	for (const t of Object.keys(goals) as Topic[])
		statuses[t] = contradictions.some((c) => c.topic === t)
			? "contradictory"
			: claims.some((c) => c.topic === t)
				? "supported"
				: candidates.some((c) => c.topic === t)
					? "partial"
					: topics.includes(t)
						? "unknown"
						: "not applicable";
	const primary =
		coreSupported ??
		(verified.length > 0 ||
			candidates.some((c) =>
				["training", "inference", "storage"].includes(c.topic),
			));
	if (!primary) statuses.purpose = "insufficient";
	else if (statuses.purpose === "unknown") statuses.purpose = "partial";
	const completed = topics.filter((t) => statuses[t] === "supported");
	const unknown = topics.filter((t) => !completed.includes(t));
	return {
		version: "3.0",
		sections: Object.fromEntries(
			(Object.keys(goals) as Topic[]).map((t) => [
				t,
				{
					status: statuses[t],
					facts: claims.filter((c) => c.topic === t),
					hypotheses: candidates.filter((c) => c.topic === t),
				},
			]),
		),
		category,
		technology,
		claims,
		candidates,
		contradictions,
		verified,
		statuses,
		completed,
		unknown,
		coverage: { completed: completed.length, total: topics.length },
		status: !primary ? "insufficient" : unknown.length ? "partial" : "complete",
	};
}
export async function investigateOffline(
	registry: Registry,
	options: {
		query?: string;
		limits?: Limits;
		signal?: AbortSignal;
		provider?: DecisionProvider;
	} = {},
) {
	const start = performance.now(),
		g = registry.graph,
		scope = g.scope;
	g.check(scope);
	const left = { ...caps, ...options.limits };
	for (const k of Object.keys(left) as (keyof typeof caps)[])
		if (!Number.isSafeInteger(left[k]) || left[k] < 0 || left[k] > caps[k])
			throw Error("Invalid investigation budget");
	const reserve = {
		tokens: Math.floor(left.tokens / 5),
		requests: Math.min(1, left.requests),
		input: Math.floor(left.input / 3),
		output: Math.floor(left.output / 2),
	};
	const timeout = AbortSignal.timeout(left.ms),
		signal = options.signal
			? AbortSignal.any([options.signal, timeout])
			: timeout;
	const objective =
		options.query ??
		"Investigate application purpose, components and workflows";
	const { topics, pending, category } = plan(
		[...g.chunks.values()],
		scope,
		options.query,
	);
	const seen = new Map<string, Chunk>(),
		history = [],
		requests = new Set<string>();
	let stop = "plan exhausted";
	const provider = options.provider ?? deterministic;
	const correct = (topic: Topic, action: Request) => {
		if (!pending.some((s) => s.corrective && s.topic === topic))
			pending.unshift({ topic, action, corrective: true });
	};
	try {
		while (pending.length) {
			signal.throwIfAborted();
			left.ms = Math.max(
				0,
				Math.floor(
					(options.limits?.ms ?? caps.ms) - (performance.now() - start),
				),
			);
			if (
				!left.ms ||
				!left.rounds ||
				!left.calls ||
				!left.chunks ||
				left.tokens <= reserve.tokens
			) {
				stop = "budget";
				break;
			}
			const cost = provider.envelope;
			if (cost) {
				if (
					![cost.input, cost.output].every(
						(n) => Number.isSafeInteger(n) && n > 0,
					)
				)
					throw Error("Invalid inference envelope");
				if (
					left.requests <= reserve.requests ||
					left.input - cost.input < reserve.input ||
					left.output - cost.output < reserve.output
				) {
					stop = "inference budget";
					break;
				}
				left.requests--;
				left.input -= cost.input;
				left.output -= cost.output;
			}
			left.rounds--;
			const decision = provider.next(
				structuredClone({
					objective,
					remaining: left,
					seen: [...seen.keys()],
					pending,
				}),
				signal,
			);
			const step = await new Promise<Step | undefined>((resolve, reject) => {
				const cancel = () => reject(Error("Cancelled"));
				signal.addEventListener("abort", cancel, { once: true });
				decision
					.then(resolve, reject)
					.finally(() => signal.removeEventListener("abort", cancel));
			});
			if (!step) {
				stop = "provider stopped";
				break;
			}
			signal.throwIfAborted();
			const { topic, action, corrective } = step;
			if (!Object.hasOwn(goals, topic) || action.scope !== scope)
				throw Error("Invalid decision");
			const q = request.parse(action);
			const signature = digest(
				JSON.stringify({ ...q, budget: undefined, limit: undefined }),
			);
			if (requests.has(signature)) {
				if (provider === deterministic) {
					pending.shift();
					continue;
				}
				stop = "duplicate";
				break;
			}
			requests.add(signature);
			const at = pending.findIndex(
				(s) => s.topic === topic && !!s.corrective === !!corrective,
			);
			if (at >= 0) pending.splice(at, 1);
			q.limit = Math.min(
				q.limit,
				left.chunks,
				q.tool === "follow_dependencies" ? left.graph : 12,
			);
			if (!q.limit) {
				stop = "graph budget";
				break;
			}
			q.budget = Math.min(q.budget, left.tokens - reserve.tokens);
			left.calls--;
			const result = await registry.execute(q, signal);
			left.tokens -= result.tokens;
			left.chunks -= result.results.length;
			if (q.tool === "follow_dependencies") left.graph -= result.results.length;
			const fresh: Chunk[] = [];
			for (const r of result.results) {
				const chunk = g.chunks.get(r.id);
				if (!chunk || seen.has(r.id) || r.content !== chunk.content) continue;
				seen.set(r.id, chunk);
				fresh.push(chunk);
			}
			history.push({
				topic,
				tool: q.tool,
				corrective: !!corrective,
				mode: result.mode,
				fallback: result.fallback,
				tokens: result.tokens,
				ranges: result.results.map(({ id, start, end }) => ({
					id,
					start,
					end,
				})),
				refs: fresh.map((c) => c.id),
			});
			if (corrective) continue;
			const route = fresh.find(
				(c) =>
					c.type === "route" &&
					g.outgoing
						.get(c.id)
						?.some(
							(e) =>
								e.type === "calls" &&
								e.status === "verified" &&
								!seen.has(e.to),
						),
			);
			if (route && left.graph)
				correct("services", {
					scope,
					tool: "follow_dependencies",
					id: route.id,
					types: ["calls"],
					depth: 2,
					objective: "Trace route through service calls",
					direction: "out",
				});
			if (options.query) {
				if (assess(options.query, [...seen.values()]).status !== "supported") {
					const words = keywords(options.query);
					const labels = operations
						.filter(([, description]) =>
							keywords(description).some((w) => words.includes(w)),
						)
						.map(([, d]) => d);
					const text = [...words, ...labels].join(" ").slice(0, 512);
					if (text)
						correct("purpose", {
							scope,
							tool: "search_code",
							text,
							mode: "sparse",
							limit: 4,
						});
				}
				continue;
			}
			for (const c of fresh) {
				if (/queue\.(add|publish)\(/i.test(c.content))
					correct("background", {
						scope,
						tool: "search_code",
						text: "consume worker take process subscribe",
					});
				if (/CREATE TABLE/i.test(c.content))
					correct("storage", {
						scope,
						tool: "search_code",
						text: "insert update select delete",
					});
				if (/load_model|\.predict\(/.test(c.content))
					correct("training", {
						scope,
						tool: "search_code",
						text: "fit train_test_split score evaluate",
					});
				if (c.role === "Documentation") {
					const text = keywords(c.content).slice(0, 10).join(" ");
					if (text)
						correct("capabilities", { scope, tool: "search_code", text });
				}
			}
		}
	} catch (e) {
		options.signal?.throwIfAborted();
		if (!timeout.aborted) throw e;
		stop = "timeout";
	}
	g.check(scope);
	const list = [...seen.values()],
		project = knowledge(registry, list, topics, category);
	const duration = performance.now() - start;
	left.ms = Math.max(0, Math.floor((options.limits?.ms ?? caps.ms) - duration));
	return {
		scope,
		fingerprint: digest(scope + [...g.chunks.keys()].join("")),
		objective,
		modules: [...new Set(list.map((c) => c.module))],
		history,
		remaining: left,
		reserve,
		stop,
		duration,
		project,
		assessment: options.query ? assess(options.query, list) : undefined,
		evidence: list.map(({ id, path, start, end, hash }) => ({
			id,
			path,
			start,
			end,
			hash,
		})),
	};
}
