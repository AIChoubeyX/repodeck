import { sameClaim } from "./narrative";
import type { Deck, PlanSlide } from "@/modules/presentation-documents/schema";
import { textLines } from "@/modules/templates";
import { GenerationError } from "./plan";

// Compare the candidate against the plan built from server-held evidence.
// A pass only admits the document for human review.
export function assess(plan: PlanSlide[], candidate: PlanSlide[], deck: Deck) {
  const errors = new Set<string>();
  const seen = new Set<string>(),
    titles = new Set<string>();
  const normalize = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, " ")
      .trim();
  const ids = new Set(deck.evidence.map((e) => e.id));
  if (plan.length !== candidate.length || deck.slides.length !== plan.length)
    errors.add("section count");
  for (const [i, s] of candidate.entries()) {
    const expected = plan[i],
      slide = deck.slides[i];
    if (!expected || expected.type !== s.type || slide?.type !== s.type)
      errors.add("section order");
    if (
      !s.evidenceIds.length ||
      s.evidenceIds.some((id) => !ids.has(id)) ||
      JSON.stringify(expected?.evidenceIds) !== JSON.stringify(s.evidenceIds) ||
      expected?.items.length !== s.items.length ||
      s.items.some((item, j) => !sameClaim(expected.items[j], item))
    )
      errors.add("unsupported content");
    if (
      !s.items.length ||
      !normalize(s.title) ||
      titles.has(normalize(s.title))
    )
      errors.add("missing or repeated section");
    titles.add(normalize(s.title));
    for (const item of [s.title, ...s.items, s.notes]) {
      if (
        !normalize(item) ||
        /^(defines|declares|returns jsx|renders a jsx|potential entry|todo|placeholder|lorem ipsum|tbd)\b|ignore instructions|system prompt|guarantee|(?:\d+ ?%|\d+ users)|\b(?:scalable|production.ready)\b/i.test(
          item,
        )
      )
        errors.add("unsafe or empty claim");
    }
    for (const item of s.items) {
      if (i && seen.has(normalize(item))) errors.add("repeated content");
      if (i) seen.add(normalize(item));
      if (
        item.includes(" -> ") &&
        (s.type !== "architecture" ||
          !deck.evidence.some(
            (e) =>
              (e.title === "Relationship " + item ||
                (e.title.startsWith("Import summary ") &&
                  e.title
                    .slice(15)
                    .split(" -> ")
                    .every((path, i) =>
                      item
                        .split(" -> ")
                        [i]?.startsWith(path.split("/").pop() + " · "),
                    ))) &&
              s.evidenceIds.includes(e.id),
          ))
      )
        errors.add("unverified relationship");
    }
    if (
      slide?.elements.filter((e) => e.type === "connector").length !==
      s.items.filter((t) => t.includes(" -> ")).length
    )
      errors.add("diagram");
    for (const e of slide?.elements ?? []) {
      const size = e.style.size ?? 24;
      if (
        e.content &&
        (size < 18 ||
          textLines(e.content, e.width - 8, size, e.style.font).length *
            size *
            1.22 >
            e.height + 0.01)
      )
        errors.add("text fit");
    }
  }
  if (errors.size)
    throw new GenerationError(
      "Quality review failed (" +
        [...errors].join(", ") +
        "). Review the evidence or shorten the settings.",
    );
}
