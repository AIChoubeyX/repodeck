import { z } from "zod";
import { inventory, refId } from "./evidence";
import { Diagnostic, ground } from "./grounding";
import {
	type Chunk,
	moduleSchema,
	type project,
	type Ref,
	validate,
} from "./schema";

const text = z.string().trim().min(1).max(800);
const ids = z.array(text).min(1).max(12);
const overview = z.strictObject({ text, ids });
const finding = z.strictObject({
	kind: z.enum([
		"feature",
		"workflow",
		"logic",
		"component",
		"security",
		"inference",
	]),
	name: text,
	text,
	ids,
});
export const wire = z.strictObject({ overview, findings: z.array(finding) });
export type Section = "overview" | "findings";
export function emptyProject(): z.infer<typeof project> {
	return {
		projectName: null,
		overview: {
			description: null,
			problemStatement: null,
			objectives: [],
			applicationType: null,
			intendedUsers: [],
			evidence: [],
		},
		technologyStack: [],
		features: [],
		architecture: { description: null, components: [], connections: [] },
		workflows: [],
		technicalImplementation: [],
		apiEndpoints: [],
		dataModels: [],
		securityMechanisms: [],
		evaluationMetrics: [],
		limitations: [],
	};
}
export function summaryData(rows: unknown[]) {
	return rows.map((row) => {
		const { evidence, ...rest } = row as { evidence: Ref[] };
		return { ...rest, ids: evidence.map(refId) };
	});
}
export { Diagnostic };

function decode<T extends z.ZodType>(type: T, value: unknown): z.infer<T> {
	const result = type.safeParse(value);
	if (!result.success) {
		const issue = result.error.issues[0];
		throw new Diagnostic(
			!value
				? "missing_content"
				: issue?.code === "invalid_type"
					? "invalid_type"
					: "invalid_shape",
		);
	}
	return result.data;
}
// One draft per call. Never add a claim until every ID resolves within this request.
export class Draft {
	private description?: z.infer<typeof overview>;
	private rows = new Map<string, z.infer<typeof finding>>();
	private refs: Map<string, Ref>;
	missing: Section[] = [];
	reason = "missing_content";
	constructor(
		private chunks: Chunk[],
		allowed?: Ref[],
	) {
		this.refs = allowed
			? new Map(allowed.map((r) => [refId(r), r]))
			: new Map([...inventory(chunks)].map(([id, v]) => [id, v.ref]));
	}
	private resolve(keys: string[]) {
		return [...new Set(keys)].map((id) => {
			const ref = this.refs.get(id);
			if (!ref) throw new Diagnostic("unknown_evidence");
			return ref;
		});
	}
	accept(raw: string, batch: boolean, keys: string[] = []) {
		let data: Record<string, unknown>;
		try {
			data = JSON.parse(raw);
		} catch {
			throw new Diagnostic("invalid_json");
		}
		if (!data || typeof data !== "object" || Array.isArray(data))
			throw new Diagnostic("invalid_type");
		const normalized = JSON.stringify(data);
		if (
			keys.some((k) => k && normalized.includes(k)) ||
			/(?:gsk_|AIza)[\w-]{8,}/.test(normalized)
		)
			throw new Diagnostic("unsafe_content");
		const wanted: Section[] = this.missing.length
			? this.missing
			: batch
				? ["findings"]
				: ["overview", "findings"];
		if (Object.keys(data).some((k) => !wanted.some((section) => section === k)))
			throw new Diagnostic("invalid_shape");
		const repairing = this.missing.includes("findings");
		this.missing = [];
		const check = (section: Section, fn: () => void) => {
			try {
				fn();
			} catch (e) {
				if (!(e instanceof Diagnostic)) throw e;
				this.reason = e.message;
				if (!this.missing.includes(section)) this.missing.push(section);
			}
		};
		if (wanted.includes("overview"))
			check("overview", () => {
				const value = decode(overview, data.overview);
				ground(value.text, this.resolve(value.ids), this.chunks);
				this.description = value;
			});
		if (wanted.includes("findings"))
			check("findings", () => {
				const list = decode(z.array(z.unknown()).max(40), data.findings);
				if (!list.length && (batch || repairing))
					throw new Diagnostic("missing_content");
				for (const item of list)
					check("findings", () => {
						const value = decode(finding, item);
						ground(
							`${value.name} ${value.text}`,
							this.resolve(value.ids),
							this.chunks,
							value.kind === "security",
						);
						this.rows.set(
							JSON.stringify([value.kind, value.name, value.ids]),
							value,
						);
					});
			});
		if (this.missing.length) throw new Diagnostic(this.reason);
	}
	get usable() {
		return !!this.description || this.rows.size > 0;
	}
	build<S extends typeof moduleSchema | typeof project>(
		schema: S,
		allowed?: Ref[],
	) {
		const result = emptyProject();
		if (this.description) {
			result.overview.description = this.description.text;
			result.overview.evidence = this.resolve(this.description.ids);
		}
		const findings: z.infer<typeof moduleSchema>["findings"] = [];
		for (const row of this.rows.values()) {
			const evidence = this.resolve(row.ids);
			const claim = {
				name: row.name,
				description: row.text,
				status: "inferred" as const,
				evidence,
			};
			findings.push(claim);
			switch (row.kind) {
				case "component":
					result.architecture.components.push({
						...claim,
						id: `c${findings.length}`,
					});
					break;
				case "workflow":
					result.workflows.push(claim);
					break;
				case "security":
					result.securityMechanisms.push(claim);
					break;
				case "feature":
					result.features.push(claim);
					break;
				case "inference":
					result.limitations.push(`Uncertain interpretation: ${row.name}`);
					result.technicalImplementation.push(claim);
					break;
				default:
					result.technicalImplementation.push(claim);
			}
		}
		const value =
			schema === moduleSchema ? { findings, evaluationMetrics: [] } : result;
		return validate(schema, JSON.stringify(value), this.chunks, allowed);
	}
}
