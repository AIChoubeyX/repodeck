import { z } from "zod";
import type { Fact } from "./facts";

export const groupSchema = z.strictObject({
	category: z.enum([
		"api",
		"data",
		"access",
		"architecture",
		"business",
		"algorithm",
		"validation",
		"errors",
		"technology",
		"detail",
	]),
	path: z.string().optional(),
	priority: z.number().int(),
	title: z.string(),
	factIds: z.array(z.string()).min(1),
});
type Group = z.infer<typeof groupSchema>;
function classify(f: Fact): [Group["category"], number, string] {
	const n = f.name;
	if (f.kind === "route") return ["api", 100, n];
	if (f.kind === "schema") return ["data", 95, n];
	if (f.kind === "behavior" || f.kind === "symbol") {
		if (
			/auth|login|signIn|session|token|password|permission|allowedOrigins/i.test(
				n,
			)
		)
			return ["access", 90, "Access and session indicators"];
		if (/validation|isInteger|isSafeInteger|validate/i.test(n))
			return ["validation", 85, "Input checks"];
		if (
			/pipeline|train_test_split|\.fit\(|\.score\(|\.predict\(|model fit|scaler/i.test(
				n,
			)
		)
			return ["algorithm", 92, "Model training and evaluation"];
		if (/SQL|\.set\(|cached value|filter|comparison/i.test(n))
			return ["business", 89, "Data processing and storage"];
		if (/^Error path/.test(n)) return ["errors", 70, "Error paths"];
		if (/Express application|createApp|Routes$/.test(n))
			return ["architecture", 88, n];
		if (/^Returns JSX|^HTTP status|^Conditional:|^Chooses by loading/.test(n))
			return [
				"detail",
				5,
				n.startsWith("Returns JSX")
					? "JSX rendering"
					: "Control flow and responses",
			];
		if (f.kind === "symbol")
			return ["architecture", 55, "Declared functions and classes"];
		return ["business", 75, "Implementation behavior"];
	}
	if (f.kind === "entry") return ["architecture", 64, "Entry points"];
	if (f.kind === "framework" || f.kind === "language")
		return ["technology", 50, n];
	if (f.kind === "dependency")
		return ["technology", 40, "Declared dependencies"];
	return ["detail", 10, f.kind];
}
export function prioritize(facts: Fact[]) {
	const groups = new Map<string, Group>();
	for (const f of facts) {
		if (!f.id) continue;
		const [category, priority, title] = classify(f);
		const scope =
			(category === "technology" && f.kind !== "dependency") ||
			title === "JSX rendering"
				? ""
				: f.evidence.path;
		const key = JSON.stringify([scope, category, title]);
		const g = groups.get(key) ?? {
			...(scope ? { path: scope } : {}),
			category,
			priority,
			title,
			factIds: [] as string[],
		};
		if (!g.factIds.includes(f.id)) g.factIds.push(f.id);
		groups.set(key, g);
	}
	return [...groups.values()].sort(
		(a, b) => b.priority - a.priority || a.title.localeCompare(b.title, "en"),
	);
}
