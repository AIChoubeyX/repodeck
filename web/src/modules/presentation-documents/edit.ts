import { z } from "zod";
import { type Deck, documentSchema } from "./schema";
export const editRequest = z.strictObject({
  action: z.literal("slides"),
  id: z.uuid(),
  revision: z.int().positive(),
  slide: z.string().max(80),
  operation: z.enum(["before", "after", "duplicate", "delete", "move"]),
  target: z.int().min(0).max(59).optional(),
});
export type Edit = z.infer<typeof editRequest>;
export function applyEdit(source: Deck, edit: Edit) {
  const d = structuredClone(source),
    slides = d.slides;
  const i = slides.findIndex((s) => s.id === edit.slide);
  if (i < 0 || d.id !== edit.id || edit.revision !== d.revision)
    throw Error("Stale slide");
  const current = slides[i];
  const id = () => crypto.randomUUID();
  switch (edit.operation) {
    case "delete":
      slides.splice(i, 1);
      break;
    case "move":
      if (edit.target === undefined || edit.target >= slides.length)
        throw Error("Invalid position");
      slides.splice(edit.target, 0, ...slides.splice(i, 1));
      break;
    case "duplicate":
      slides.splice(i + 1, 0, {
        ...current,
        id: id(),
        elements: current.elements.map((e) => ({ ...e, id: id() })),
      });
      break;
    default:
      slides.splice(i + Number(edit.operation === "after"), 0, {
        id: id(),
        type: "blank",
        layout: "blank",
        background: current.background,
        notes: "",
        evidenceIds: [],
        elements: [],
      });
  }
  const num = (n: number) => String(n).padStart(2, "0");
  slides.forEach((s, i) => {
    const folio = s.elements.find(
      (e) => e.style.font === "monospace" && /^\d\d \/ \d\d$/.test(e.content),
    );
    if (folio) folio.content = num(i + 1) + " / " + num(slides.length);
  });
  d.revision++;
  d.updatedAt = new Date().toISOString();
  return documentSchema.parse(d);
}
