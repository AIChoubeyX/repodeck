import { z } from "zod";
import { goals, projectKnowledge } from "../../../cli/src/offline";
import { response } from "../../../cli/src/tools";
import type { Knowledge } from "../../../cli/src/references/authoring";
import { suspect } from "../../../cli/src/semantic";
import type { Investigation } from "./session";
import type { Model } from "./model";

const decision = z.strictObject({
  gap: z.string().max(250),
  calls: z
    .array(
      z.strictObject({ tool: response.shape.tool, args: z.string().max(400) }),
    )
    .min(1)
    .max(4),
});
const tools =
  "Request 1-4 targeted tools to resolve evidence gaps. args is a JSON object encoded as a string. get_repository_overview, inspect_routes, inspect_schema take {}. inspect_module {module}, find_references {symbol}, search_code {text,mode} sparse for exact or hybrid/dense for concepts, read_source_range {id,start,end} within shown E-number. ";
const topics = Object.keys(goals) as (keyof typeof goals)[];
const plain = z
  .string()
  .trim()
  .min(1)
  .max(210)
  .regex(/^[ -~]+$/);
export const synthesis = z.strictObject({
  category: z.enum([
    "machine learning",
    "backend",
    "full stack",
    "unspecified",
    "generative AI",
  ]),
  findings: z
    .array(
      z.strictObject({
        topic: z.enum(topics),
        status: z.enum([
          "implemented",
          "documented",
          "partial",
          "contradictory",
        ]),
        text: plain,
        support: z
          .array(
            z.strictObject({
              id: z.string(),
              quote: z.string().min(5).max(140),
            }),
          )
          .min(1)
          .max(3),
      }),
    )
    .min(4)
    .max(22),
  questions: z.array(plain).max(8),
});
type Findings = z.infer<typeof synthesis>;
export class Partial extends Error {}
export const review = z.strictObject({
  grounded: z.boolean(),
  completeCore: z.boolean(),
  coherent: z.boolean(),
  clean: z.boolean(),
  issues: z.array(plain),
});
export function accept(r: z.infer<typeof review>) {
  if (
    !r.grounded ||
    !r.completeCore ||
    !r.coherent ||
    !r.clean ||
    r.issues.length
  )
    throw new Partial("Review failed");
}
export const audit =
  "Reject unsupported or contradictory facts, omissions of principal capabilities, incoherent workflows or links, import-only inferences, contamination and unsupported metrics. Check each statement against its own citations. completeCore requires accurate purpose, capabilities and component responsibilities. Allow nonessential unknowns. Empty issues on success.";
export function canonical(s: Investigation, data: Findings): Knowledge {
  s.check();
  const claims: Knowledge["project"]["claims"] = [],
    candidates: typeof claims = [],
    contradictions: typeof claims = [];
  const ids = new Set<string>();
  const technology = new Map<string, Set<string>>();
  for (const f of data.findings) {
    if (suspect.test(f.text) || /\d\s*%|https?:/.test(f.text))
      throw new Partial("Unsafe claim");
    let code = false;
    const refs = f.support.map(({ id, quote }) => {
      const row = s.resolve(id);
      const c = s.registry.graph.chunks.get(row.id)!;
      if (!row.content.includes(quote) || quote.trim().length < 5)
        throw new Partial("Unanchored");
      if (
        !/Documentation|Configuration|Test/.test(c.role) &&
        !["section", "configuration", "import"].includes(c.type) &&
        !/^(\s*import\b|\s*\/\/)/.test(quote)
      ) {
        code = true;
        if (f.status === "implemented") {
          const seen = technology.get(c.language) ?? new Set();
          seen.add(c.id);
          technology.set(c.language, seen);
        }
      }
      ids.add(row.id);
      return row.id;
    });
    if (f.status === "implemented" && !code)
      throw new Partial("Documentation alone");
    const target =
      f.status === "implemented"
        ? claims
        : f.status === "contradictory"
          ? contradictions
          : candidates;
    target.push({
      topic: f.topic,
      text: f.status === "documented" ? "Documented: " + f.text : f.text,
      refs,
    });
  }
  const evidence = [...s.issued.values()]
    .filter((e) => ids.has(e.id))
    .map(({ id, path, start, end }) => ({
      id,
      path,
      start,
      end,
      hash: s.registry.graph.chunks.get(id)!.hash,
    }));
  const verified = s.registry.graph.edges.filter(
    (e) =>
      e.status === "verified" &&
      e.type === "calls" &&
      e.from !== e.to &&
      [e.from, e.to, e.ref].every((id) => ids.has(id)) &&
      evidence.some(
        (x) => x.id === e.ref && x.start <= e.start && x.end >= e.end,
      ),
  );
  const project = projectKnowledge({
    topics,
    category: data.category,
    claims,
    candidates,
    contradictions,
    verified,
    coreSupported: true,
    technology: [...technology].map(([name, refs]) => ({
      name,
      refs: [...refs],
    })),
  });
  for (const t of [
    "purpose",
    "capabilities",
    "components",
    "workflows",
  ] as const)
    if (!project.completed.includes(t)) throw new Partial("Missing " + t);
  return { scope: s.scope, fingerprint: s.fingerprint, evidence, project };
}

export async function investigate(
  s: Investigation,
  m: Model,
  progress: (p: string) => void,
) {
  progress("Retrieving project evidence");
  await s.call({ tool: "get_repository_overview", limit: 3, budget: 900 });
  const text = "main application start create generate workflow";
  await s.call({ tool: "search_code", text, mode: "sparse", limit: 2 });
  const warmup = new AbortController();
  const pending =
    s.registry.graph.chunks.size > 40
      ? s.warm(text, AbortSignal.any([s.signal, warmup.signal])).catch(() => {
          s.timing.denseFallback = true;
        })
      : Promise.resolve();
  for (const phase of ["plan", "correct"] as const) {
    progress(
      phase === "plan"
        ? "Investigating architecture"
        : "Investigating workflows",
    );
    const sources = s.packet(phase === "plan" ? 1700 : 3000);
    const d = await m.ask(
      phase,
      decision,
      tools +
        (s.graphEnabled
          ? "follow_dependencies {id,direction} in/out/both. "
          : "") +
        (phase === "plan"
          ? "Discover core business logic, entry points, architecture and purpose."
          : "Correct missing or conflicting evidence. Prioritize implementation of workflows, capabilities, storage, limitations and security. Use different queries."),
      { overview: s.overview, sources, history: s.history },
    );
    for (const { tool, args } of d.calls) {
      const fields = z.record(z.string(), z.unknown()).parse(JSON.parse(args));
      if (
        tool === "search_code" &&
        ["dense", "hybrid"].includes(String(fields.mode))
      )
        await pending;
      if (["scope", "limit", "budget", "tool"].some((k) => k in fields))
        throw Error("Reserved argument");
      if ("id" in fields) {
        const key = z.string().parse(fields.id);
        if (!Object.hasOwn(sources, key)) throw Error("Unavailable id");
        fields.id = s.resolve(key).id;
      }
      await s.call({ ...fields, tool, limit: 3, budget: 1200 });
    }
  }
  warmup.abort();
  progress("Verifying project understanding");
  const sources = s.packet(3190);
  const data = await m.ask(
    "synthesize",
    synthesis,
    "Explain the application in 10-16 compact findings. Include identity, purpose as executive summary, problem, users, capabilities, components with responsibilities, communication, ordered workflows, stack and algorithms, data, integrations, security, reliability, strengths and limitations where supported. Use implemented for source-backed purpose, components, workflows and capabilities. Separate intentions, partial evidence and conflicts. List unresolved questions. Each support needs an E-number and a short exact contiguous quote (5-100 chars) demonstrating behavior.",
    { sources },
  );
  for (const f of data.findings)
    for (const a of f.support)
      if (!Object.hasOwn(sources, a.id)) throw new Partial("Missing citation");
  const knowledge = canonical(s, data);
  const cited = Object.fromEntries(
    Object.entries(sources).filter(([id]) =>
      data.findings.some((f) => f.support.some((a) => a.id === id)),
    ),
  );
  accept(
    await m.ask("verify", review, audit, {
      sources: cited,
      findings: data.findings.map((f) => ({
        ...f,
        support: f.support.map((a) => a.id),
      })),
    }),
  );
  return { knowledge, data };
}
