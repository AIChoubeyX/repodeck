import { z } from "zod";
import { inventory, refId } from "./evidence";
import { Diagnostic, ground } from "./grounding";
import { linkEvidence } from "./links";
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
// Keep reading legacy security rows, but ask providers for descriptive findings only.
const descriptionRow = finding.extend({
	kind: finding.shape.kind.exclude(["security"]),
});
export const wire = z.strictObject({
	overview,
	findings: z.array(descriptionRow),
});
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
			"required JSON fields",
		);
	}
	return result.data;
}

export type Hint = {
	subject: string;
	reason: string;
	needed: string;
	ids?: string[];
};
type Target = {
	section: Section;
	name: string;
	text: string;
	kind?: string;
	ids: string[];
};
function sameSubject(old: Target, next: Target) {
	if (old.kind !== next.kind || old.section !== next.section) return false;
	if (old.text === next.text) return true;
	if (old.name !== next.name) return false;
	const tokens = (s: string) =>
		s
			.toLowerCase()
			.match(/[a-z_]{4,}/g)
			?.filter(
				(w) =>
					![
						"with",
						"from",
						"that",
						"this",
						"uses",
						"data",
						"code",
						"method",
						"function",
						"implementation",
						"using",
						"returns",
						"value",
						"input",
					].includes(w),
			) ?? [];
	const words = new Set(tokens(old.text));
	const changed = new Set(tokens(next.text));
	const overlap = [...changed].filter((w) => words.has(w)).length;
	return overlap > 0 && overlap >= Math.ceil(changed.size / 3);
}
// One draft per request stage. Only cited and resolved claims can survive.
export class Draft {
	private description?: z.infer<typeof overview>;
	private rows = new Map<string, z.infer<typeof finding>>();
	private refs: Map<string, Ref>;
	private targets: Target[] = [];
	private links?: Map<string, Set<string>>;
	missing: Section[] = [];
	hints: Hint[] = [];
	stop = false;
	constructor(
		private chunks: Chunk[],
		private allowed?: Ref[],
	) {
		this.refs = allowed
			? new Map(allowed.map((r) => [refId(r), r]))
			: new Map([...inventory(chunks)].map(([id, v]) => [id, v.ref]));
	}
	private resolve(keys: string[]) {
		return [...new Set(keys)].map((id) => {
			const ref = this.refs.get(id);
			if (!ref) throw new Diagnostic("unknown_evidence", "valid supplied ID");
			return ref;
		});
	}
	private verify(target: Target) {
		const validate = (ids: string[]) =>
			ground(
				`${target.name} ${target.text}`,
				this.resolve(ids),
				this.chunks,
				target.kind === "security",
			);
		try {
			validate(target.ids);
			return target.ids;
		} catch (error) {
			if (
				this.allowed ||
				!(error instanceof Diagnostic) ||
				!["incompatible_evidence", "unverified_metric"].includes(error.message)
			)
				throw error;
			try {
				this.links ??= linkEvidence(this.chunks, this.refs);
			} catch {
				throw error;
			}
			for (const id of new Set(
				target.ids.flatMap((k) => [...(this.links?.get(k) ?? [])]),
			)) {
				if (target.ids.includes(id)) continue;
				const ids = [...target.ids, id];
				try {
					validate(ids);
					return ids;
				} catch {
					/* preserve the original diagnostic */
				}
			}
			throw error;
		}
	}
	accept(raw: string, batch: boolean, keys: string[] = []) {
		const pending = new Set(this.targets);
		const repairing = pending.size > 0;
		this.hints = [];
		this.stop = repairing;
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
		if (Object.keys(data).some((k) => !wanted.some((s) => s === k)))
			throw new Diagnostic("invalid_shape");
		this.missing = [];
		this.targets = [];
		const reject = (section: Section, e: unknown, target?: Target) => {
			if (!(e instanceof Diagnostic)) throw e;
			if (target) this.targets.push(target);
			const subject =
				(
					target?.name ||
					target?.text.split(/\s+/).slice(0, 6).join(" ") ||
					section
				)
					.replace(/[^\p{L}\p{N} ._/-]/gu, " ")
					.trim()
					.slice(0, 80) || section;
			const ids = target
				? [
						...new Set(
							target.ids.flatMap((id) => [id, ...(this.links?.get(id) ?? [])]),
						),
					].filter((id) => this.refs.has(id))
				: undefined;
			if (ids && e.needed === "dependency manifest") {
				for (const [key, ref] of this.refs) {
					if (ids.length >= 12) break;
					if (
						/(?:^|\/)(?:package\.json|requirements[^/]*\.txt|pyproject\.toml)$/i.test(
							ref.path,
						) &&
						!ids.includes(key)
					)
						ids.push(key);
				}
			}
			this.hints.push({
				subject,
				reason: e.message,
				needed: e.needed,
				...(ids?.length ? { ids } : {}),
			});
			if (!this.missing.includes(section)) this.missing.push(section);
			if (
				[
					"unsolicited_diagnosis",
					"unsupported_inference",
					"unsupported_security",
				].includes(e.message)
			)
				this.stop = true;
		};
		const acceptOne = (section: Section, item: unknown) => {
			let target: Target | undefined;
			try {
				const value =
					section === "overview"
						? { ...decode(overview, item), name: "", kind: undefined }
						: decode(finding, item);
				target = { ...value, section };
				if (repairing) {
					const current = target;
					const original = [...pending].find((t) => sameSubject(t, current));
					if (!original)
						throw new Diagnostic("changed_subject", "original subject");
					pending.delete(original);
				}
				const ids = this.verify(target);
				if (value.kind === undefined)
					this.description = { text: value.text, ids };
				else {
					const key = JSON.stringify([value.kind, value.name, ids]);
					if (this.rows.has(key) && repairing)
						throw new Diagnostic(
							"duplicate_repair",
							"distinct supported detail",
						);
					if (!this.rows.has(key)) this.rows.set(key, { ...value, ids });
				}
			} catch (e) {
				reject(section, e, target);
			}
		};
		if (wanted.includes("overview")) acceptOne("overview", data.overview);
		if (wanted.includes("findings")) {
			try {
				const list = decode(z.array(z.unknown()).max(40), data.findings);
				if (!list.length && (batch || repairing))
					throw new Diagnostic("missing_content", "supported findings");
				for (const item of list) acceptOne("findings", item);
			} catch (e) {
				reject("findings", e);
			}
		}
		for (const t of pending)
			if (!this.missing.includes(t.section))
				reject(t.section, new Diagnostic("omitted", "original subject"), t);
		if (this.missing.length)
			throw new Diagnostic(this.hints.at(-1)?.reason ?? "missing_content");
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
				origin:
					row.kind === "inference" ? ("uncertain" as const) : ("ai" as const),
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
