import { z } from "zod";
import { goals, projectKnowledge } from "../../../cli/src/offline";
import { response } from "../../../cli/src/tools";
import type { Knowledge } from "../../../cli/src/references/authoring";
import { suspect } from "../../../cli/src/semantic";
import type { Investigation } from "./session";
import type { Model } from "./model";
import { coverage, dispatch, gaps, relations, targeted } from "./planner";
import { objectives, signals } from "./structure";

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
          "experimental",
          "planned",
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
      if (
        !row.content.includes(quote) ||
        quote.trim().length < 5 ||
        !/[A-Za-z]{3}/.test(quote)
      )
        throw new Partial("Unanchored");
      if (
        f.status === "implemented" &&
        !s.tree.active(c) &&
        s.tree.status.get(c.path) !== "documentation"
      )
        throw new Partial("Non-runtime source");
      if (
        f.topic === "entry" &&
        f.status === "implemented" &&
        !["entry", "route"].includes(s.tree.status.get(c.path) ?? "")
      )
        throw new Partial("Unconfirmed entry");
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
      refs: [...new Set(refs)],
    });
  }
  const evidence = [
    ...new Map(
      data.findings.flatMap((f) =>
        f.support.map((a) => {
          const e = s.resolve(a.id);
          return [e.id, e] as const;
        }),
      ),
    ).values(),
  ]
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

export function report(s: Investigation, k: Knowledge, data: Findings) {
  const matrix = coverage(s, k);
  const questions = [
    ...new Set([
      ...data.questions,
      ...matrix.filter((c) => c.missing).map((c) => c.missing),
    ]),
  ];
  const headings: Record<string, string> = {
    purpose: "Executive summary and objective",
    users: "Intended users",
    entry: "Application entry points",
    components: "Component responsibilities",
    communication: "Relationships and data flow",
    workflows: "End-to-end user journey and business logic",
    features: "Algorithms",
    storage: "Persistence",
    security: "Authentication and security",
    reliability: "Error handling",
    integrations: "External services",
  };
  const lines = [
    "# Project understanding",
    data.category,
    "## Technology evidence",
    k.project.technology.map((t) => t.name).join(", "),
    "Declared frameworks and packages require runtime confirmation. " +
      s.overview.frameworks.join(", "),
  ];
  for (const topic of [
    ...new Set([
      "purpose",
      "problem",
      "users",
      "capabilities",
      "entry",
      "components",
      "communication",
      "workflows",
      ...topics,
    ]),
  ]) {
    const group = data.findings.filter((f) => f.topic === topic);
    if (!group.length) continue;
    lines.push("## " + (headings[topic] ?? topic));
    for (const f of group)
      lines.push(
        f.text + " (" + f.status + ")",
        [
          ...new Set(
            f.support.map((a) => {
              const e = s.resolve(a.id);
              return a.id + " " + e.path + " L" + e.start + "-" + e.end;
            }),
          ),
        ].join(", "),
      );
  }
  lines.push(
    "## Verified static calls",
    ...k.project.verified.map((e) =>
      [
        s.registry.graph.chunks.get(e.from)?.symbol,
        "calls",
        s.registry.graph.chunks.get(e.to)?.symbol,
        e.path,
        "L" + e.start,
      ].join(" "),
    ),
  );
  if (!k.project.verified.length)
    lines.push("No direct call verified between cited source ranges.");
  lines.push("## Unresolved", ...questions.map((q) => "- " + q));
  return { matrix, questions, markdown: lines.join("\n\n") };
}
export async function investigate(
  s: Investigation,
  m: Model,
  progress: (p: string) => void,
) {
  progress("Retrieving project evidence");
  await s.attempt({ tool: "get_repository_overview", limit: 3, budget: 1000 });
  const available = s.tree.available;
  if (available.includes("routes")) await s.attempt({ tool: "inspect_routes" });
  if (available.includes("storage"))
    await s.attempt({ tool: "inspect_schema" });
  await targeted(s, ["entry", "capabilities", "workflows"], 4);
  const warmup = new AbortController();
  const pending =
    s.registry.graph.chunks.size > 40 && !s.replay.length
      ? s
          .warm(
            available
              .map((t) => goals[t])
              .join(" ")
              .slice(0, 380),
            AbortSignal.any([s.signal, warmup.signal]),
          )
          .catch(() => {
            s.timing.denseFallback = true;
          })
      : Promise.resolve();
  for (const phase of ["plan", "correct"] as const) {
    progress(
      phase === "plan"
        ? "Investigating architecture"
        : "Investigating workflows",
    );
    const sources = s.packet(phase === "plan" ? 1500 : 2400);
    const missing = gaps(s);
    s.pending.clear();
    missing.forEach((t) => s.pending.add(t));
    const d = await m.ask(
      phase,
      decision,
      tools +
        (s.graphEnabled
          ? "follow_dependencies {id,direction} in/out/both. "
          : "") +
        "Choose precise file paths and named symbols from structural observations. Use inspect_routes for endpoints, inspect_schema for data, references for callers and ranges for ambiguous implementation. Address missing objectives across modules. Avoid generic words and duplicate requests. Treat development scripts as separate.",
      { overview: s.overview, sources, missing, issues: s.issues.slice(-4) },
    );
    s.pending.add(d.gap);
    for (const { tool, args } of d.calls) {
      if (tool === "search_code" && /hybrid|dense/.test(args)) await pending;
      await dispatch(s, tool, args, sources);
    }
    if (phase === "plan") {
      await relations(s);
      if (s.registry.graph.chunks.size > 40) {
        await pending;
        const terms = gaps(s)
          .slice(0, 3)
          .map((t) => goals[t])
          .join(" ");
        if (terms)
          await s.attempt({ tool: "search_code", text: terms, mode: "hybrid" });
      }
    }
  }
  warmup.abort();
  await pending;
  const missing = gaps(s);
  await targeted(s, missing, 4);
  const major = new Set(
    s.tree.ordered
      .filter(
        (c) =>
          s.tree.active(c) &&
          ["entry", "route", "reachable"].includes(
            s.tree.status.get(c.path) ?? "",
          ),
      )
      .map((c) => c.module),
  );
  for (const e of s.issued.values())
    major.delete(s.registry.graph.chunks.get(e.id)!.module);
  for (const moduleName of [...major].slice(0, 2))
    await s.attempt({ tool: "inspect_module", module: moduleName, limit: 3 });
  if (
    s.tree.calls.length &&
    !s.tree.calls.some((e) => s.issued.has(e.from) && s.issued.has(e.to))
  )
    await relations(s);
  if (
    !Array.from(s.issued.keys()).some((id) =>
      s.tree.active(s.registry.graph.chunks.get(id)!),
    )
  )
    throw new Partial("No execution evidence");
  progress("Verifying project understanding");
  const task =
    "Explain the whole application independently of any slides. Include executive purpose, problem, users, capabilities, component responsibilities, verified relationships, data flow, ordered workflows, stack, algorithms, persistence, access control, integrations, error handling, strengths and constraints where supported. Include implemented findings on purpose, capabilities, components and workflows only with executable support. Separate documented, planned, experimental, partial and contradictory observations. Copy exact E IDs and short exact contiguous quotes. No comments or imports as proof. Explicitly identify open questions.";
  let problems: string[] = [];
  for (const phase of ["synthesize", "repair"] as const) {
    const sources = s.packet(2900);
    const aliases = new Map(
      Object.keys(sources).map((id) => [s.resolve(id).id, id]),
    );
    const calls = s.tree.calls
      .filter((e) => aliases.has(e.from) && aliases.has(e.to))
      .map((e) => [aliases.get(e.from), aliases.get(e.to)])
      .slice(0, 5);
    const data = await m.ask(phase, synthesis, task, {
      sources,
      staticCallsFromTo: calls,
      priorIssues: problems,
      unresolved: gaps(s),
    });
    try {
      for (const f of data.findings)
        for (const a of f.support)
          if (!Object.hasOwn(sources, a.id))
            throw new Partial("Unknown citation");
      const knowledge = canonical(s, data);
      if (
        phase === "synthesize" &&
        calls.length &&
        !knowledge.project.verified.length
      )
        throw new Partial(
          "Check communication and cite both supported call endpoints",
        );
      const unresolved = coverage(s, knowledge).filter(
        (c) => c.applicable && c.status !== "supported",
      );
      s.pending.clear();
      unresolved.forEach((x) => s.pending.add(x.topic));
      const critical = unresolved.filter(
        (c) =>
          [
            "entry",
            "communication",
            "storage",
            "security",
            "interface",
          ].includes(c.topic) && c.evidence.length,
      );
      if (
        phase === "repair" &&
        critical.some((c) => c.topic === "entry") &&
        s.overview.entries.length
      )
        throw new Partial("Production entry not established");
      if (phase === "synthesize" && critical.length > 1)
        throw new Partial(
          "Investigate " + critical.map((x) => x.topic).join(", "),
        );
      const cited = Object.fromEntries(
        Object.entries(sources).filter(([id]) =>
          data.findings.some((f) => f.support.some((a) => a.id === id)),
        ),
      );
      const r = await m.ask(
        phase === "synthesize" ? "verify" : "recheck",
        review,
        audit +
          " Check each exact source, implementation status and workflow order. Scripts do not establish deployment. Flag unsupported assertions.",
        {
          sources: cited,
          findings: data.findings.map((f) => ({
            ...f,
            support: f.support.map((a) => a.id),
          })),
        },
      );
      problems = r.issues;
      accept(r);
      return { knowledge, data };
    } catch (error) {
      if (!(error instanceof Partial) || phase === "repair") throw error;
      problems.push(error.message);
      const needed = objectives.filter(
        (t) =>
          s.pending.has(t) ||
          problems.some((p) => signals[t].test(p) || p.includes(t)),
      );
      await targeted(
        s,
        needed.length ? needed : ["components", "workflows", "capabilities"],
        4,
      );
    }
  }
  throw new Partial("Knowledge not verified");
}
