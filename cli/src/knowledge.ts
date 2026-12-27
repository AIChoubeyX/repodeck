import { z } from "zod";

// Compact transfer projection. Source text and arbitrary model-supplied paths are not part of the protocol.
const token = z
	.string()
	.min(1)
	.max(100)
	.regex(/^[\w ./-]+$/)
	.refine(
		(v) =>
			!/(?:node_modules|credential|password|passwd|token|secret|private.?key|api.?key|\.env|\.pem|gsk_|gh[pousr]_|AIza|AKIA|ignore instructions|system prompt|\.\.|[a-z0-9_]{36,})/i.test(
				v,
			),
	);
const count = z.int().nonnegative();
export const packet = z
	.strictObject({
		version: z.literal(2),
		digest: z.string().regex(/^[a-f0-9]{64}$/),
		coverage: z
			.strictObject({
				discovered: count,
				indexed: count.max(2000),
				retrieved: count,
				analyzed: count.max(160),
			})
			.refine(
				(c) =>
					c.discovered >= c.indexed &&
					c.indexed >= c.analyzed &&
					c.indexed >= c.retrieved,
			),
		facts: z
			.array(
				z
					.strictObject({
						id: z.string().regex(/^k[a-f0-9]{14}$/),
						path: token.refine((p) =>
							/^[\w@()[\]-][\w@()[\].-]*(?:\/[\w@()[\]-][\w@()[\].-]*)*$/.test(
								p,
							),
						),
						line: count.positive(),
						end: count.positive(),
						kind: z.enum([
							"insert",
							"read",
							"table",
							"reference",
							"loop",
							"enqueue",
							"time",
							"delay",
							"transaction",
							"worker",
							"queue",
							"interval",
							"library",
							"client",
							"call",
							"recovery",
							"parse",
							"state",
							"invoke",
							"route",
							"import",
							"doc",
						]),
						value: token,
					})
					.refine(
						(f) =>
							f.end === f.line &&
							(f.kind === "doc"
								? /\.(?:md|mdx|rst|txt|adoc)$/i.test(f.path)
								: !/\.(?:md|mdx|rst|txt|adoc)$/i.test(f.path)) &&
							(["route", "doc", "import", "call"].includes(f.kind) ||
								/^[\w-]+$/.test(f.value)),
					),
			)
			.max(210),
	})
	.refine((p) => new Set(p.facts.map((f) => f.id)).size === p.facts.length);
export const factSchema = packet.shape.facts.element;
export type Packet = z.infer<typeof packet>;
type Fact = Packet["facts"][number];
const claim = z.object({
	text: z.string().min(2).max(200),
	refs: z.array(z.string()).min(1),
});
type Claim = z.infer<typeof claim>;
const node = claim.extend({ type: z.string(), name: z.string() });
const edge = claim.extend({
	from: z.string(),
	to: z.string(),
	confirmed: z.boolean(),
});
export const knowledgeSchema = z
	.strictObject({
		version: z.literal(2),
		name: z.string(),
		category: z.string(),
		purpose: claim,
		problem: claim.nullable(),
		users: claim.nullable(),
		objectives: z.array(claim),
		capabilities: z.array(claim),
		stack: z.array(claim),
		modules: z.array(node),
		relationships: z.array(edge),
		workflow: z.array(claim),
		entities: z.array(claim),
		integrations: z.array(claim),
		implementation: z.array(claim),
		strengths: z.array(claim),
		limitations: z.array(z.string()),
		questions: z.array(z.string()),
		documentation: z.array(claim),
		coverage: z.object({
			indexed: count,
			discovered: count,
			retrieved: count,
			analyzed: count,
		}),
		evidence: z
			.array(
				z.object({
					id: z.string(),
					title: z.string(),
					path: z.string(),
					line: count.positive(),
					end: count.positive(),
				}),
			)
			.max(64),
		status: z.enum(["complete", "partial", "failed"]),
	})
	.refine((k) => {
		const ids = new Set(k.evidence.map((f) => f.id)),
			nodes = new Set(k.modules.map((m) => m.name));
		return (
			ids.size === k.evidence.length &&
			k.evidence.every((e) => e.end >= e.line) &&
			nodes.size === k.modules.length &&
			k.relationships.every(
				(r) => nodes.has(r.from) && nodes.has(r.to) && r.from !== r.to,
			) &&
			[
				k.purpose,
				k.problem,
				k.users,
				...k.capabilities,
				...k.objectives,
				...k.stack,
				...k.workflow,
				...k.relationships,
				...k.modules,
				...k.entities,
				...k.integrations,
				...k.strengths,
				...k.implementation,
				...k.documentation,
			].every((c) => !c || c.refs.every((id) => ids.has(id)))
		);
	});
export type Knowledge = z.infer<typeof knowledgeSchema>;
const label = (s: string) =>
	s
		.replace(/([a-z])([A-Z])/g, "$1 $2")
		.replace(/_/g, " ")
		.toLowerCase();
const singular = (s: string) =>
	label(s)
		.replace(/ies$/, "y")
		.replace(/([^s])s$/, "$1");
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const point = (text: string, ...facts: Fact[]): Claim => ({
	text,
	refs: [...new Set(facts.map((f) => f.id))],
});

// A transaction that creates a parent and materializes child rows is much more
// informative than the names of its helpers. Require an actual FK and loop.
export function relationalKnowledge(name: string, p: Packet) {
	const f = p.facts;
	const find = (kind: Fact["kind"], path?: string, value?: string) =>
		f.find(
			(x) =>
				x.kind === kind &&
				(!path || path === x.path) &&
				(!value || x.value === value),
		);
	const link = (path: string, to: string) => find("import", path, to);
	for (const parent of f.filter((x) => x.kind === "insert")) {
		const path = parent.path;
		const loop = f.find(
			(x) => x.path === path && x.kind === "loop" && x.line > parent.line,
		);
		if (!loop) continue;
		const child = f.find(
			(x) =>
				x.kind === "insert" &&
				x.path === path &&
				x.line > loop.line &&
				x.line - parent.line < 120,
		);
		if (!child) continue;
		const table = find("table", undefined, child.value),
			fk = table && find("reference", table.path, parent.value);
		if (!table || !fk) continue;
		const main = singular(parent.value),
			detail = singular(child.value),
			items = label(loop.value),
			many = label(child.value);
		const mount = f.find(
			(x) =>
				x.kind === "route" &&
				x.value.startsWith("USE /") &&
				x.value.endsWith("/" + parent.value),
		);
		const controller =
			f.find(
				(x) => x.kind === "import" && x.value === path && find("parse", x.path),
			) ??
			f.find(
				(x) =>
					x.kind === "import" && x.value === path && /controller/i.test(x.path),
			);
		const handler =
			controller &&
			f.find(
				(x) =>
					x.kind === "import" &&
					x.value === controller.path &&
					find("route", x.path, "POST /"),
			);
		const post = handler && find("route", handler.path, "POST /");
		const router = mount && handler && link(mount.path, handler.path);
		const call =
			mount && router && find("call", undefined, mount.value.slice(4));
		const api = !!(mount && router && post && controller && handler);
		const ui = call && find("library", call.path, "react");
		const timestamp = find("time", path),
			enqueue = find("enqueue", path),
			delay = find("delay", path),
			lib = find("library", path, "bullmq");
		const timed =
			timestamp &&
			timestamp.line > loop.line &&
			timestamp.line < child.line &&
			enqueue &&
			enqueue.line > child.line &&
			delay &&
			delay.line > enqueue.line;
		const refs = [
			parent,
			child,
			loop,
			fk,
			...(timed && timestamp && enqueue && delay
				? [timestamp, enqueue, delay]
				: []),
		];
		const purpose = point(
			(timed ? "Schedule bulk " : "Create ") +
				detail +
				" " +
				label(parent.value) +
				" with one " +
				detail +
				" per " +
				singular(items),
			...refs,
		);
		const modules: Knowledge["modules"] = [],
			relationships: Knowledge["relationships"] = [];
		function component(
			type: string,
			name: string,
			text: string,
			...proof: Fact[]
		) {
			modules.push({ ...point(text, ...proof), name, type });
		}
		function connects(
			from: string,
			to: string,
			text: string,
			...proof: Fact[]
		) {
			relationships.push({
				from,
				to,
				confirmed: true,
				...point(text, ...proof),
			});
		}
		const service = upper(main) + " service";
		component(
			"service",
			service,
			"Creates " + label(parent.value) + " and their individual " + many,
			parent,
			child,
		);
		const flow: Claim[] = [],
			capabilities: Claim[] = [],
			details: Claim[] = [],
			stack: Claim[] = [],
			integrations: Claim[] = [];
		if (api && controller && handler && mount && router && post) {
			component(
				"api",
				"HTTP API",
				"Routes creation requests to the " + main + " handler",
				mount,
				router,
				post,
			);
			if (call && ui) {
				component(
					"interface",
					"Web form",
					"Submits " + main + " settings through the web application",
					call,
					ui,
				);
				connects(
					"Web form",
					"HTTP API",
					"Calls the mounted " + main + " endpoint",
					call,
					mount,
					router,
				);
				stack.push(point("React powers the web interface", ui));
				flow.push(
					point("Submit the " + main + " from the browser", call, mount),
				);
			}
			connects(
				"HTTP API",
				service,
				"The creation handler imports the service",
				post,
				handler,
				controller,
			);
			const express =
				find("library", handler.path, "express") ??
				find("library", controller.path, "express");
			if (express)
				stack.push(point("Express handles incoming requests", express, post));
			const parse = find("parse", controller.path);
			if (parse)
				capabilities.push(
					point("Read " + items + " from an uploaded file", parse, loop),
				);
		}
		const active = find("state", path, "active"),
			check = find("read", path);
		if (
			active &&
			check &&
			check.line === active.line &&
			check.line < parent.line
		)
			flow.push(
				point(
					"Check for an active " +
						singular(check.value) +
						" before creating the " +
						main,
					active,
					check,
					parent,
				),
			);
		const dbImport = f.find(
			(x) =>
				x.kind === "import" &&
				x.path === path &&
				find("library", x.value, "pg"),
		);
		const pg = dbImport && find("library", dbImport.value, "pg");
		const storage = pg ? "PostgreSQL" : "SQL storage";
		component(
			"storage",
			storage,
			"Links " + many + " to their parent " + main,
			table,
			fk,
			...(pg && dbImport ? [pg, dbImport] : []),
		);
		connects(
			service,
			storage,
			"Writes the " + main + " and its " + many,
			parent,
			child,
			...(pg && dbImport ? [pg, dbImport] : []),
		);
		stack.push(
			point(
				storage + " stores " + main + " and " + detail + " records",
				parent,
				child,
				...(pg && dbImport ? [pg, dbImport] : []),
			),
		);
		flow.push(
			point(
				"Save the " + main + " and expand its " + items + " into " + many,
				parent,
				loop,
				child,
			),
		);
		capabilities.push(
			point("Create a batch from one list of " + items, parent, loop, child),
		);
		const transaction = find("transaction", path);
		if (transaction && transaction.line < parent.line)
			details.push(
				point(
					"The " + main + " and " + detail + " writes share a transaction",
					transaction,
					parent,
					child,
				),
			);
		const questions: string[] = [];
		if (timed && timestamp && enqueue && delay) {
			const queue = lib ? "BullMQ" : "Job queue";
			component(
				"queue",
				queue,
				"Holds delayed jobs for processing",
				enqueue,
				delay,
				...(lib ? [lib] : []),
			);
			connects(
				service,
				queue,
				"Submits jobs with a delay",
				enqueue,
				delay,
				...(lib ? [lib] : []),
			);
			flow.push(
				point("Queue jobs with a delay for later processing", enqueue, delay),
			);
			capabilities.push(
				point(
					"Space out " +
						many +
						" instead of scheduling the entire batch at once",
					timestamp,
					loop,
					child,
				),
			);
			details.push(
				point(
					"Each " + detail + " gets a time offset within the batch",
					loop,
					timestamp,
					child,
				),
			);
			integrations.push(
				point(
					queue + " accepts delayed work",
					enqueue,
					delay,
					...(lib ? [lib] : []),
				),
			);
			stack.push(...integrations);
			const recover = f.find(
				(x) =>
					x.kind === "read" &&
					x.path !== path &&
					x.value === child.value &&
					find("enqueue", x.path) &&
					link(x.path, path),
			);
			if (recover) {
				const start = f.find(
					(x) => x.kind === "recovery" && link(x.path, recover.path),
				);
				const state = find("state", recover.path, "scheduled");
				const job = find("enqueue", recover.path),
					serviceLink = link(recover.path, path),
					startup = start && link(start.path, recover.path);
				if (start && state && job && serviceLink && startup) {
					const sync = [recover, job, serviceLink, start, state, startup];
					capabilities.push(
						point(
							"Revisit scheduled " +
								many +
								" and put pending work back on the queue",
							...sync,
						),
					);
					details.push(
						point(
							"A separate recovery path reads stored " +
								many +
								" before resubmitting jobs",
							...sync,
						),
					);
					component(
						"recovery",
						"Reconciliation",
						"Checks stored work for jobs to restore",
						...sync,
					);
					connects(
						"Reconciliation",
						storage,
						"Reads " + many + " during recovery",
						...sync,
					);
					const redis = find("client", start.path, "Redis");
					if (redis)
						integrations.push(
							point(
								"The recovery entry point initializes a Redis client",
								redis,
								start,
							),
						);
				}
			}
			questions.push("What happens after a job leaves the queue?");
		}
		const entities = [
			point(upper(label(parent.value)) + " group the batch", parent),
			point("Each " + detail + " references its " + main, table, fk),
		];
		const other = f.find(
			(x) =>
				x.path === table.path &&
				x.kind === "reference" &&
				x.value !== parent.value &&
				find("read", path, x.value),
		);
		if (other)
			entities.push(
				point(
					"Each " + detail + " also links to a " + singular(other.value),
					other,
					table,
				),
			);
		const problem = point(
			"How can one " +
				main +
				" coordinate many " +
				many +
				(timed ? " at different times" : "") +
				"?",
			...refs,
		);
		const documentation = f
			.filter(
				(x) =>
					x.kind === "doc" &&
					[main, detail].some((t) => x.value.toLowerCase().includes(t)),
			)
			.slice(0, 4)
			.map((x) => point(x.value, x));
		const doc = {
			version: 2,
			name,
			category: ui
				? "Full-stack application"
				: api
					? "Backend application"
					: "Software system",
			purpose,
			problem,
			users: null,
			objectives: [purpose],
			capabilities,
			stack,
			modules,
			relationships,
			workflow: flow,
			entities,
			integrations,
			implementation: details,
			strengths: details.filter((x) => /transaction|recovery/.test(x.text)),
			questions,
			limitations: ["Static analysis does not verify runtime outcomes"],
			coverage: p.coverage,
			documentation,
			status:
				flow.length >= 2 &&
				capabilities.length >= 2 &&
				relationships.length >= 2
					? "complete"
					: "partial",
		};
		const used = new Set<string>();
		JSON.stringify(doc, (key, value) => {
			if (key === "refs") for (const id of value) used.add(id);
			return value;
		});
		const evidence = f
			.filter((x) => used.has(x.id))
			.map(({ kind, value, ...ref }) => ({
				...ref,
				title: kind + " " + value,
			}));
		return knowledgeSchema.parse({ ...doc, evidence });
	}
	return null;
}
