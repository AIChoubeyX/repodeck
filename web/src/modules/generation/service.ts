import { investigate } from "./investigate";
import { intelligence } from "./plan";
import { assess } from "./quality";
import { z } from "zod";
import { project, config } from "@/modules/projects/schema";
import {
  documentSchema,
  type PlanSlide,
} from "@/modules/presentation-documents/schema";
import { compose } from "@/modules/templates";
import { GenerationError, story } from "./plan";
import { enhance, prompt } from "./narrative";
export const input = z.strictObject({
  id: z.uuid(),
  requestId: z.uuidv4(),
  mode: z.enum(["ai", "deterministic"]),
  consent: z.literal(true),
  reviewed: z.literal(true),
  config,
});
type RequestData = z.infer<typeof input>;
export type Operation = (
  op: "reserve" | "release" | "finish",
  payload?: unknown,
) => Promise<unknown>;
export type Writer = (
  body: ReturnType<typeof prompt>["body"],
  count: number,
  options?: { max: number; signal: AbortSignal; estimate: number },
) => Promise<string>;
export function assemble(
  a: RequestData,
  source: z.infer<typeof project>,
  plan: PlanSlide[],
  evidence: ReturnType<typeof story>["evidence"],
) {
  const c = a.config,
    now = new Date().toISOString();
  if (plan.length !== c.count)
    throw new GenerationError("Slide plan is incomplete.");
  return documentSchema.parse({
    version: 1,
    id: a.id,
    projectId: source.id,
    title: c.title,
    subtitle: c.subtitle,
    purpose: c.purpose,
    template: c.template,
    aspect: c.aspect,
    width: c.aspect === "16:9" ? 1600 : 1200,
    height: 900,
    font: c.font,
    mode: a.mode,
    slides: compose(plan, c),
    evidence,
    revision: 1,
    createdAt: now,
    updatedAt: now,
  });
}
export async function generate(
  a: RequestData,
  operation: Operation,
  write: Writer,
  owner?: string,
  signal?: AbortSignal,
) {
  const reservation = z
    .object({
      state: z.string(),
      project: z.unknown().optional(),
      updated: z.string().optional(),
    })
    .safeParse(await operation("reserve"));
  if (!reservation.success)
    throw new GenerationError("Presentation unavailable.");
  const { state, updated } = reservation.data;
  if (state === "saved" || state === "existing") return;
  if (state !== "reserved")
    throw new GenerationError(
      state === "empty"
        ? "No credits left. An upgrade is required."
        : state === "limit"
          ? "Daily generation limit reached."
          : "Generation is active or this request has already been used. Refresh the workspace.",
    );
  try {
    const source = project.parse(reservation.data.project);
    const review = intelligence(source);
    let { plan, evidence } = story(source, a.config, review);
    let slides = plan;
    if (a.mode === "ai") {
      try {
        const packet = source.metrics?.investigation;
        if (packet && review.knowledge) {
          const k = await investigate(
            review.knowledge,
            packet,
            write,
            owner,
            signal,
          );
          ({ plan, evidence } = story(source, a.config, {
            ...review,
            knowledge: k,
          }));
          slides = plan;
          const lead = slides[0],
            focus = [
              k.capabilities[0],
              ...k.relationships.slice(0, 1),
              ...k.focus,
            ];
          lead.notes =
            "Demonstrate: " +
            focus
              .map((f) => f.text)
              .join(". ")
              .slice(0, 650);
          lead.evidenceIds = [
            ...new Set([...lead.evidenceIds, ...focus.flatMap((f) => f.refs)]),
          ];
        } else {
          const { body } = prompt(plan, a.config.purpose);
          slides = enhance(plan, await write(body, a.config.count));
        }
      } catch (e) {
        if (e instanceof GenerationError) throw e;
        throw new GenerationError(
          "AI generation unavailable. Retry later or choose deterministic generation explicitly.",
        );
      }
    }
    signal?.throwIfAborted();
    const document = assemble(a, source, slides, evidence);
    assess(plan, slides, document);
    const result = await operation("finish", {
      updated,
      document,
      config: a.config,
    });
    if (!z.object({ state: z.literal("saved") }).safeParse(result).success)
      throw new GenerationError(
        "The configuration changed or the reservation expired. Refresh before retrying.",
      );
  } catch (e) {
    await operation("release").catch(() => {});
    throw e;
  }
}
