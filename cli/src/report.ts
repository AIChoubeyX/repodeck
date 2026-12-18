import { z } from "zod";

const count = z.number().int().nonnegative();
const names = z.array(z.string());
export const reportSchema = z.object({
	schemaVersion: z.literal("1.0"),
	projectName: z.string().nullable(),
	description: z.string().nullable(),
	languages: names,
	frameworks: names,
	dependencies: names,
	directoryStructure: names,
	entryPoints: names,
	documentation: names,
	configurationFiles: names,
	selectedFiles: z.array(
		z.object({
			path: z.string().regex(/^(?!\/|[A-Za-z]:|(?:.*\/)?\.\.(?:\/|$)).+/),
			language: z.string().nullable(),
			size: count,
			reason: z.string(),
			content: z.string(),
		}),
	),
	statistics: z.object({
		totalFilesDiscovered: count,
		includedFiles: count,
		excludedFiles: count,
		totalSelectedBytes: count,
		excludedByReason: z.record(z.string(), count),
		skippedDirectories: count,
		skippedLinks: count,
	}),
	warnings: names,
});
export type Report = z.infer<typeof reportSchema>;
