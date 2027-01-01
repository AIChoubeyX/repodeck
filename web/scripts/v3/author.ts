import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  authoringContext,
  type Knowledge,
  type Settings,
} from "../../../cli/src/references/authoring";
import { PresentationIndex } from "../../../cli/src/references/search";
import { suspect } from "../../../cli/src/semantic";
import { compose } from "@/modules/templates";
import {
  documentSchema,
  type PlanSlide,
} from "@/modules/presentation-documents/schema";
import { layout } from "@/modules/export/layout";
import type { Config } from "@/modules/projects/schema";
import { accept, audit, review, Partial } from "./knowledge";
import type { Model } from "./model";
import type { Investigation } from "./session";

const line = z
  .string()
  .trim()
  .min(1)
  .regex(/^[ -~]+$/);
export const outline = z.strictObject({
  slides: z.array(
    z.strictObject({
      type: z.enum([
        "title",
        "overview",
        "architecture",
        "workflow",
        "feature",
        "stack",
        "highlight",
        "comparison",
        "conclusion",
      ]),
      title: line.max(64),
      items: z.array(line.max(110)).min(1).max(4),
      notes: z.string().max(230),
      citations: z.array(z.string()).min(1).max(8),
    }),
  ),
});
export type Variant = "A" | "B" | "C";
export function approved(index: { state: { records: { review: string }[] } }) {
  if (!index.state.records.some((p) => p.review === "reviewed"))
    throw new Partial("No approved patterns");
}
export async function guidance(
  variant: Variant,
  k: Knowledge,
  settings: Settings,
) {
  if (variant === "A") return [];
  if (variant === "B")
    return [
      "Lead with a concrete user need. Explain responsibilities before data flow. Close with a supported tradeoff.",
    ];
  const index = PresentationIndex.open();
  approved(index);
  const { presentation } = await authoringContext(index, k, settings, 5000);
  if (!presentation.guidance.length)
    throw new Partial("No matching approved guidance");
  return presentation.guidance.map(
    ({ pattern, roles, layout, density, slots, guidance }) => {
      if (
        !index.state.records.some(
          (p) => p.id === pattern && p.review === "reviewed",
        ) ||
        suspect.test(guidance) ||
        /\d%|https?:|@/.test(guidance)
      )
        throw new Partial("Invalid guidance");
      return { roles, layout, density, slots, guidance };
    },
  );
}
export function facts(s: Investigation, k: Knowledge) {
  const claims: Record<string, Knowledge["project"]["claims"][number]> = {};
  k.project.claims.forEach((c, i) => {
    if (k.project.statuses[c.topic] === "supported") claims["F" + i] = c;
  });
  const links = new Map<string, string[]>();
  const primary = Object.keys(claims)
    .filter((id) => claims[id].topic === "capabilities")
    .slice(0, 3);
  for (const edge of k.project.verified) {
    const [a, b] = [edge.from, edge.to].map(
      (id) => s.registry.graph.chunks.get(id)?.symbol,
    );
    if (a && b && a !== b && [a, b].every((x) => /^[\w.]{1,35}$/.test(x)))
      links.set(a + " -> " + b, [edge.from, edge.to, edge.ref]);
  }
  return {
    claims,
    links,
    context: {
      primary,
      facts: Object.fromEntries(
        Object.entries(claims).map(([id, c]) => [id, [c.topic, c.text]]),
      ),
      links: [...links.keys()].slice(0, 12),
    },
  };
}
export function render(
  result: z.infer<typeof outline>,
  config: Config,
  k: Knowledge,
  f: ReturnType<typeof facts>,
) {
  const { slides } = result;
  const n = config.count;
  if (
    slides.length !== n ||
    slides[0].type !== "title" ||
    slides[1].type !== "overview" ||
    slides[2].type !== "architecture" ||
    slides[3].type !== "workflow" ||
    slides[n - 1].type !== "comparison"
  )
    throw new Partial("Structure");
  const seen = new Set<string>();
  const visible = slides
    .flatMap((slide) => [slide.title, ...slide.items])
    .join(" ")
    .toLowerCase();
  for (const id of f.context.primary) {
    const terms = f.claims[id].text.toLowerCase().match(/[a-z]{4,}/g) ?? [];
    if (
      !slides.some((slide) => slide.citations.includes(id)) ||
      (terms.length &&
        !terms.some((term) => visible.includes(term.slice(0, 5))))
    )
      throw new Partial("Missing visible capability " + id);
  }
  if (
    f.context.links.length &&
    !slides[2].items.some((item) => f.context.links.includes(item))
  )
    throw new Partial("Missing verified relationship");
  if (!f.context.links.length && !/component overview/i.test(slides[2].title))
    throw new Partial("Unverified architecture title");
  const plan: PlanSlide[] = slides.map(({ citations, ...slide }, i) => {
    const cited = citations.map((id) => {
      if (!Object.hasOwn(f.claims, id)) throw new Partial("Foreign citation");
      return f.claims[id];
    });
    const refs = new Set(cited.flatMap((c) => c.refs));
    const text = [slide.title, ...slide.items, slide.notes].join(" ");
    if (
      suspect.test(text) ||
      /[^\x20-\x7e]|%|https?:|@|[{};]|(?:file inventory|scanner|chunk id)/i.test(
        text,
      ) ||
      [...text.matchAll(/\d+/g)].some(
        ([num]) => !cited.some((c) => c.text.includes(num)),
      )
    )
      throw new Partial("Unsafe content");
    if (
      (i === 0 && (slide.items.length !== 1 || slide.title !== config.title)) ||
      (i > 0 && (slide.type === "title" || slide.items.length < 2))
    )
      throw new Partial("Density");
    const required = [null, "purpose", "components", "workflows"][i];
    if (i > 0 && i <= 3 && slide.items.length < 3)
      throw new Partial("Insufficient explanation");
    if (i === 0 && slide.items[0].length < 16)
      throw new Partial("Missing subtitle");
    if (i === 1 && !cited.some((c) => c.topic === "capabilities"))
      throw new Partial("Missing solution");
    if (i === n - 1)
      for (const topic of ["strengths", "limitations"] as const)
        if (
          k.project.completed.includes(topic) &&
          !cited.some((c) => c.topic === topic)
        )
          throw new Partial("Missing tradeoff");
    if (required && !cited.some((c) => c.topic === required))
      throw new Partial("Missing core citation");
    for (const item of [slide.title, ...slide.items]) {
      if (seen.has(item.toLowerCase())) throw new Partial("Repetition");
      seen.add(item.toLowerCase());
      if (/->|=>/.test(item)) {
        const link = f.links.get(item);
        if (
          slide.type !== "architecture" ||
          !link ||
          !f.context.links.includes(item)
        )
          throw new Partial("Unsupported edge");
        for (const id of link) refs.add(id);
      }
    }
    return { ...slide, evidenceIds: [...refs] };
  });
  const now = new Date().toISOString();
  const { title, template, aspect, font, purpose } = config;
  const composed = compose(plan, config);
  for (const slide of composed) {
    if (slide.type === "overview") {
      const labels = slide.elements.filter(
        (e) =>
          e.type === "text" &&
          !e.evidenceIds.length &&
          ["SCOPE", "OBJECTIVE"].includes(e.content),
      );
      const titles =
        labels.length === 4
          ? ["PROBLEM", "SOLUTION", "CAPABILITY", "OUTCOME"]
          : ["PROBLEM", "SOLUTION", "CAPABILITIES"];
      labels.forEach((e, i) => {
        e.content = titles[i] ?? e.content;
      });
    }
    if (slide.type === "architecture") {
      for (const e of slide.elements)
        if (e.type === "text" && e.evidenceIds.length) {
          e.style.font = config.font;
          e.style.weight = 600;
        }
    }
  }
  const deck = documentSchema.parse({
    version: 1,
    id: randomUUID(),
    projectId: randomUUID(),
    title,
    subtitle: slides[0].items[0],
    template,
    aspect,
    font,
    purpose,
    width: aspect === "16:9" ? 1600 : 1200,
    height: 900,
    mode: "ai",
    revision: 1,
    createdAt: now,
    updatedAt: now,
    slides: composed,
    evidence: k.evidence.map((e) => ({
      id: e.id,
      title: e.path.slice(-160),
      path: e.path,
      line: e.start,
    })),
  });
  for (const slide of deck.slides)
    for (const e of slide.elements) {
      if (e.type === "text" && e.evidenceIds.length) {
        const { size, lines } = layout(e);
        if (size < 16 || lines.length * size > e.height)
          throw new Partial("Unreadable text");
      }
    }
  return deck;
}
export async function author(
  s: Investigation,
  m: Model,
  k: Knowledge,
  config: Config,
  settings: Settings,
  variant: Variant,
  progress: (p: string) => void,
) {
  progress("Retrieving presentation guidance");
  const patterns = await guidance(variant, k, settings);
  const f = facts(s, k);
  progress("Authoring slides");
  const result = await m.ask(
    "author",
    outline,
    "Write exactly config.count slides. Use title (exact configured title, ONE project-specific subtitle 16-80 characters), overview (3-4 items on problem, solution and capabilities), architecture (3-4 items including component responsibilities and a literal supplied directed link if available; otherwise title Component overview), workflow (3-4 ordered methodology steps from input through processing to user outcome), optional relevant sections, last comparison (two concrete items, strength first then limitation). Cite F keys per slide. Explain and cite every primary capability visibly, retaining key terms. Only use arrows in exact link items. Use short descriptive headings, 45-95 character explanations, brief notes. No metrics, code, generic filler or file listings. Patterns only guide organization.",
    {
      ...f.context,
      config,
      audience: settings.audience,
      patterns,
      requiredCitations: [
        "cover takeaway",
        "purpose and capabilities",
        "components",
        "workflows",
      ],
    },
  );
  progress("Validating presentation");
  const deck = render(result, config, k, f);
  accept(
    await m.ask(
      "validate",
      review,
      audit +
        " Check the problem, solution, every primary capability in visible text, directed links, component responsibilities, workflow sequence and tradeoffs. Reject filler and missing primary information even when cited in notes. Only F keys and supplied links are evidence.",
      { ...f.context, ...result },
    ),
  );
  progress("Preparing editor document");
  s.check();
  return { deck, result, patterns };
}
