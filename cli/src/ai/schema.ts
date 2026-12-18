import { z } from "zod";

const str = z.string().trim().min(1);
const line = z.number().int().positive();
export const reference = z.strictObject({
	path: str,
	startLine: line,
	endLine: line,
});
export type Ref = z.infer<typeof reference>;
const evidence = z.array(reference).min(1);
const claim = z.strictObject({
	name: str,
	description: str,
	status: z.enum([
		"implemented",
		"documented",
		"planned",
		"inferred",
		"installed",
	]),
	evidence,
});
const claims = z.array(claim);
const metrics = z.array(z.strictObject({ quote: str, evidence }));
export const moduleSchema = z.strictObject({
	findings: claims,
	evaluationMetrics: metrics,
});
export const project = z.strictObject({
	projectName: str.nullable(),
	overview: z.strictObject({
		description: str.nullable(),
		problemStatement: str.nullable(),
		objectives: z.array(str),
		applicationType: str.nullable(),
		intendedUsers: z.array(str),
		evidence: z.array(reference),
	}),
	technologyStack: claims,
	features: claims,
	architecture: z.strictObject({
		description: str.nullable(),
		components: z.array(claim.extend({ id: str })),
		connections: z.array(
			z.strictObject({
				from: str,
				to: str,
				description: str,
				status: z.enum(["implemented", "documented", "inferred"]),
				evidence,
			}),
		),
	}),
	workflows: claims,
	technicalImplementation: claims,
	apiEndpoints: claims,
	dataModels: claims,
	securityMechanisms: claims,
	evaluationMetrics: metrics,
	presentationOutline: z
		.array(
			z.strictObject({
				title: str,
				objective: str,
				talkingPoints: z.array(str).min(1),
				evidence,
			}),
		)
		.min(8)
		.max(12),
	limitations: z.array(str),
});
const count = z.number().int().nonnegative();
export const intelligence = project.extend({
	schemaVersion: z.literal("1.0"),
	moduleSummaries: z.array(moduleSchema),
	analysisMetadata: z.strictObject({
		model: str,
		strategy: z.enum(["direct", "hierarchical"]),
		filesAnalyzed: count,
		filesOmitted: count,
		filesPartial: count,
		filteredFiles: count,
		batchesProcessed: count,
		failedBatches: count,
		apiRequests: count,
		retries: count,
		estimatedInputTokens: count,
		inputTokens: count.nullable(),
		outputTokens: count.nullable(),
		durationMs: count,
		coverage: z.enum(["partial", "full"]),
		ranges: z.array(reference),
		omittedPaths: z.array(str),
		partialPaths: z.array(str),
	}),
});
export type Chunk = Ref & {
	content: string;
	language: string | null;
	reason: string;
	frameworkHints?: string[];
};
export type Summary = z.infer<typeof moduleSchema>;
export function references(value: unknown): Ref[] {
	if (!value || typeof value !== "object") return [];
	if ("path" in value) return [reference.parse(value)];
	return Object.values(value).flatMap(references);
}
export function validate<T extends typeof moduleSchema | typeof project>(
	schema: T,
	raw: string,
	chunks: Chunk[],
	allowed?: Ref[],
) {
	const result = schema.parse(JSON.parse(raw));
	function source(ref: Ref) {
		const within = (r: Ref) =>
			ref.path === r.path &&
			ref.startLine >= r.startLine &&
			ref.endLine <= r.endLine;
		const chunk = chunks.find(within);
		if (
			!chunk ||
			ref.endLine < ref.startLine ||
			(allowed && !allowed.some(within))
		)
			throw Error("Invalid evidence");
		return chunk.content
			.split("\n")
			.slice(ref.startLine - chunk.startLine, ref.endLine - chunk.startLine + 1)
			.join("\n");
	}
	references(result).forEach(source);
	for (const metric of result.evaluationMetrics) {
		if (
			!/\d/.test(metric.quote) ||
			!metric.evidence.some((r) => source(r).includes(metric.quote))
		)
			throw Error("Unsupported metric");
	}
	if ("architecture" in result) {
		const a = result.architecture;
		const ids = new Set(a.components.map((c) => c.id));
		if (
			ids.size !== a.components.length ||
			a.connections.some((c) => !ids.has(c.from) || !ids.has(c.to)) ||
			(a.description && !ids.size)
		)
			throw Error("Invalid graph");
		const o = result.overview;
		if (
			!o.evidence.length &&
			(result.projectName ||
				o.description ||
				o.applicationType ||
				o.problemStatement ||
				o.objectives.length ||
				o.intendedUsers.length)
		)
			throw Error("Missing overview evidence");
	}
	return result as z.infer<T>;
}
