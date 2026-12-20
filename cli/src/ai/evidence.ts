import { createHash } from "node:crypto";
import type { Chunk, Ref } from "./schema";

export function evidenceId(ref: Ref, text: string) {
	return createHash("sha256")
		.update(JSON.stringify([ref.path, ref.startLine, ref.endLine, text]))
		.digest("hex")
		.slice(0, 12);
}
export function inventory(chunks: Chunk[]) {
	const entries = new Map<string, { ref: Ref; snippet: string }>();
	for (const c of chunks) {
		const lines = c.content.split("\n");
		for (let i = 0; i < lines.length; i += 8) {
			const part = lines.slice(i, i + 8);
			const snippet = part.join("\n");
			if (!snippet.trim()) continue;
			const ref = {
				path: c.path,
				startLine: c.startLine + i,
				endLine: c.startLine + i + part.length - 1,
			};
			entries.set(evidenceId(ref, snippet), { ref, snippet });
		}
	}
	return entries;
}
export function sourceData(chunks: Chunk[]) {
	return chunks.map((c) => ({
		path: c.path,
		blocks: Object.fromEntries(
			[...inventory([c])].map(([id, v]) => [id, v.snippet]),
		),
	}));
}
export function refId(r: Ref) {
	return evidenceId(r, "summary");
}
