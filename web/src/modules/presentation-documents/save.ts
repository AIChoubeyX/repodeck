import { z } from "zod";
import { documentSchema, slide, type Deck } from "./schema";
export const snapshot = z.strictObject({
  id: z.uuid(),
  revision: z.int().positive(),
  slides: z.array(slide).min(1).max(60),
});
export function merge(current: Deck, input: z.infer<typeof snapshot>) {
  if (current.id !== input.id || input.revision !== current.revision)
    return null;
  const originals = new Map(
    current.slides.flatMap((s) => s.elements.map((e) => [e.id, e] as const)),
  );
  const slides = input.slides.map((s) => ({
    ...s,
    elements: s.elements.map((e) => {
      const old = originals.get(e.id);
      if (e.type === "image" && !z.uuid().safeParse(e.assetId).success)
        throw Error("Invalid image");
      if (
        !old ||
        old.edited ||
        old.content !== e.content ||
        old.type !== e.type ||
        old.assetId !== e.assetId
      )
        return { ...e, edited: true, evidenceIds: [] };
      return { ...e, evidenceIds: old.evidenceIds };
    }),
  }));
  return documentSchema.parse({
    ...current,
    slides,
    revision: current.revision + 1,
    updatedAt: new Date().toISOString(),
  });
}
