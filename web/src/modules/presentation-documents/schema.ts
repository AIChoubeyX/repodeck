import { z } from "zod";
import { aspects, fonts, templates, purposes } from "@/modules/projects/schema";
const id = z.string().regex(/^[a-zA-Z0-9_-]{1,80}$/);
const color = z.string().regex(/^#[\da-f]{6}$/i);
const text = z.string().regex(/^[^\p{Cf}\u0000-\u0008\u000b-\u001f]*$/u);
const refs = z.array(id).max(64);
const element = z
  .strictObject({
    id,
    type: z.enum([
      "text",
      "image",
      "rectangle",
      "line",
      "shape",
      "node",
      "connector",
      "code",
    ]),
    x: z.number().nonnegative(),
    y: z.number().nonnegative(),
    width: z.number().positive(),
    height: z.number().positive(),
    z: z.int().nonnegative(),
    style: z.strictObject({
      fill: color.optional(),
      color: color.optional(),
      size: z.number().min(8).max(160).optional(),
      italic: z.boolean().optional(),
      weight: z.number().min(100).max(1000).optional(),
      font: text.max(120).optional(),
      align: z.enum(["left", "center", "right"]).optional(),
      radius: z.number().nonnegative().optional(),
    }),
    content: text.max(600),
    evidenceIds: refs,
    edited: z.boolean().optional(),
    assetId: id.optional(),
  })
  .refine((e) => e.type !== "image" || !!e.assetId);
const kinds = z.enum([
  "title",
  "overview",
  "stack",
  "architecture",
  "feature",
  "conclusion",
  "workflow",
  "highlight",
  "comparison",
  "future",
  "blank",
]);
export type PlanSlide = {
  type: z.infer<typeof kinds>;
  title: string;
  items: string[];
  notes: string;
  evidenceIds: string[];
};
export const slide = z.strictObject({
  id,
  type: kinds,
  layout: id,
  background: color,
  elements: z.array(element).max(80),
  notes: text.max(1200),
  evidenceIds: refs,
});
export const documentSchema = z
  .strictObject({
    version: z.literal(1),
    id: z.uuid(),
    projectId: z.uuid(),
    title: text.min(1).max(120),
    subtitle: text.max(240),
    purpose: z.enum(purposes),
    template: z.enum(templates),
    aspect: z.enum(aspects),
    width: z.literal([1600, 1200]),
    height: z.literal(900),
    font: z.enum(fonts),
    mode: z.enum(["ai", "deterministic"]),
    slides: z.array(slide).min(1).max(60),
    evidence: z
      .array(
        z.strictObject({
          id,
          title: text.max(160),
          path: text.max(180),
          line: z.int().positive(),
        }),
      )
      .max(64),
    revision: z.int().positive(),
    createdAt: z.iso.datetime(),
    updatedAt: z.iso.datetime(),
  })
  .superRefine((d, c) => {
    const fail = () =>
      c.addIssue({
        code: "custom",
        message: "Invalid document geometry, reference, identity or size",
      });
    const ids = new Set<string>(),
      evidence = new Set(d.evidence.map((e) => e.id));
    if (
      evidence.size !== d.evidence.length ||
      d.width !== (d.aspect === "16:9" ? 1600 : 1200) ||
      new TextEncoder().encode(JSON.stringify(d)).length > 400000
    )
      fail();
    for (const s of d.slides) {
      for (const item of [s, ...s.elements]) {
        if (ids.has(item.id) || item.evidenceIds.some((k) => !evidence.has(k)))
          fail();
        ids.add(item.id);
      }
      for (const e of s.elements)
        if (
          e.x + e.width > d.width + 0.001 ||
          e.y + e.height > d.height + 0.001
        )
          fail();
    }
  });
export type Deck = z.infer<typeof documentSchema>;
export type Slide = Deck["slides"][number];
export type Element = Slide["elements"][number];
