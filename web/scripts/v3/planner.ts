import { request } from "../../../cli/src/tools";
import type { Knowledge } from "../../../cli/src/references/authoring";
import type { Investigation } from "./session";
import { objectives, signals, type Objective } from "./structure";
import { safe } from "./session";

const essential = new Set([
  "identity",
  "problem",
  "users",
  "purpose",
  "capabilities",
  "components",
  "workflows",
  "strengths",
  "limitations",
]);
export function coverage(s: Investigation, k?: Knowledge) {
  const calls = s.tree.calls;
  return objectives.map((topic) => {
    const applicable = essential.has(topic) || s.tree.available.includes(topic);
    const evidence = [...s.aliases]
      .filter(
        ([, e]) =>
          s.tree.active(s.registry.graph.chunks.get(e.id)!) &&
          signals[topic].test(e.content),
      )
      .map(([key]) => key);
    const findings = k?.project.claims.filter((x) => x.topic === topic) ?? [];
    const conflicts =
      k?.project.contradictions.filter((x) => x.topic === topic) ?? [];
    const linked =
      topic === "communication" &&
      (k
        ? k.project.verified.length
        : calls.some((e) => s.issued.has(e.from) && s.issued.has(e.to)));
    const status = conflicts.length
      ? "contradictory"
      : findings.length || (linked && k)
        ? "supported"
        : evidence.length || linked
          ? "partial"
          : applicable
            ? "missing"
            : "unknown applicability";
    return {
      topic,
      applicable,
      status,
      evidence,
      findings,
      conflicts,
      missing:
        applicable && status !== "supported" ? "Unverified " + topic : "",
    };
  });
}
export function gaps(s: Investigation) {
  return coverage(s)
    .filter((c) => c.applicable && !c.evidence.length)
    .map((c) => c.topic);
}
export async function targeted(
  s: Investigation,
  topics: Objective[],
  budget: number,
) {
  const used = new Set<string>();
  for (const topic of topics) {
    if (budget <= 0) break;
    const matches = s.tree.ordered.filter(
      (c) =>
        s.tree.active(c) &&
        !s.issued.has(c.id) &&
        !used.has(c.path) &&
        c.type !== "import" &&
        safe(c.path + " " + c.content) &&
        signals[topic].test(c.content),
    );
    const focusScore = (c: (typeof matches)[number]) =>
      Math.min(
        4,
        c.content.split("\n").filter((l) => signals[topic].test(l)).length,
      ) *
        8 +
      (signals[topic].test(c.symbol) ? 20 : 0) +
      (s.tree.status.get(c.path) === "entry" ? 10 : 0) +
      (c.role === "Business service" ? 8 : 0);
    matches.sort((a, b) => focusScore(b) - focusScore(a));
    const c =
      matches.find(
        (c) => !Array.from(s.issued.values()).some((e) => e.path === c.path),
      ) ?? matches[0];
    if (!c) continue;
    used.add(c.path);
    const rows = await s.attempt({
      tool: "inspect_module",
      module: c.path,
      limit: 5,
      budget: 2600,
    });
    budget--;
    const focus = rows.find(
      (e) => signals[topic].test(e.content) && e.end - e.start > 8,
    );
    if (focus && budget > 0) {
      const offset = focus.content
        .split("\n")
        .findIndex((l) => signals[topic].test(l));
      if (offset >= 0) {
        const center = focus.start + offset;
        await s.attempt({
          tool: "read_source_range",
          id: focus.id,
          start: Math.max(focus.start, center - 3),
          end: Math.min(focus.end, center + 5),
        });
        budget--;
      }
    }
  }
}
export async function relations(s: Investigation) {
  if (!s.graphEnabled) return;
  const edges = s.tree.calls.filter((e) =>
    [e.from, e.to].every((id) => {
      const c = s.registry.graph.chunks.get(id);
      return c && s.tree.active(c) && safe(c.path + " " + c.content);
    }),
  );
  const score = (e: (typeof edges)[number]) =>
    Number(s.issued.has(e.from)) * 5 +
    Number(s.issued.has(e.to)) * 3 +
    Number(
      s.registry.graph.chunks.get(e.from)?.path !==
        s.registry.graph.chunks.get(e.to)?.path,
    ) *
      2;
  const edge = edges.sort((a, b) => score(b) - score(a))[0];
  if (!edge) return;
  const from = s.registry.graph.chunks.get(edge.from)!,
    to = s.registry.graph.chunks.get(edge.to)!;
  if (!s.issued.has(from.id))
    await s.attempt({ tool: "inspect_module", module: from.path });
  if (s.issued.has(from.id))
    await s.attempt({
      tool: "follow_dependencies",
      id: from.id,
      types: ["calls"],
      direction: "out",
      depth: 1,
    });
  if (!s.issued.has(to.id))
    await s.attempt({ tool: "find_references", symbol: to.symbol });
}
export async function dispatch(
  s: Investigation,
  tool: string,
  args: string,
  shown: Record<string, unknown>,
) {
  try {
    const fields = JSON.parse(args);
    if (
      !fields ||
      typeof fields !== "object" ||
      Array.isArray(fields) ||
      ["scope", "tool", "budget", "limit"].some((k) => k in fields)
    )
      throw Error();
    if ("id" in fields) {
      if (typeof fields.id !== "string" || !Object.hasOwn(shown, fields.id))
        throw Error();
      const e = s.resolve(fields.id);
      if (
        tool === "read_source_range" &&
        (fields.start < e.start || fields.end > e.end)
      )
        throw Error();
      fields.id = e.id;
    }
    if (
      tool === "search_code" &&
      /^(class|main|function|index|service|app|code)$/i.test(
        String(fields.text).trim(),
      )
    )
      throw Error();
    if (tool === "follow_dependencies" && !s.graphEnabled) throw Error();
    const q = request.parse({
      ...fields,
      tool,
      scope: s.scope,
      limit: 4,
      budget: 1600,
    });
    return await s.attempt(q);
  } catch (error) {
    s.check();
    if (
      error instanceof Error &&
      !(error instanceof SyntaxError) &&
      error.name !== "ZodError" &&
      error.message !== ""
    )
      throw error;
    s.issues.push({
      code: "unsupported",
      suggestion: "Use a specific selector, shown ID and valid arguments.",
    });
    return [];
  }
}
