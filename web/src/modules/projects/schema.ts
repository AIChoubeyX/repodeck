import { packet } from "../../../../cli/src/knowledge";
import { z } from "zod";
export const purposes = [
  "Technical project overview",
  "College project presentation",
  "Interview project explanation",
  "Product demonstration",
  "Research project",
] as const;
export const fonts = [
  "Inter",
  "Arial",
  "Roboto",
  "Poppins",
  "Georgia",
  "Calibri",
] as const;
export const templates = [
  "Developer Minimal",
  "Midnight Terminal",
  "Modern Corporate",
] as const;
export const aspects = ["16:9", "4:3"] as const;
export const counts = [5, 8, 10, 12, 15, 20] as const;
const text = z
  .string()
  .trim()
  .regex(/^[^\p{Cc}\p{Cf}]*$/u);
const title = text.min(1).max(120);
export const config = z.strictObject({
  title,
  subtitle: text.max(240),
  description: text.max(125).optional(),
  focus: z.enum(["default", "operations", "api"]).optional(),
  count: z.literal(counts),
  purpose: z.enum(purposes),
  font: z.enum(fonts),
  template: z.enum(templates),
  aspect: z.enum(aspects),
});
export type Config = z.infer<typeof config>;
export const change = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("rename"), id: z.uuid(), title }),
  z.strictObject({ action: z.literal("delete"), id: z.uuid() }),
  z.strictObject({ action: z.literal("save"), id: z.uuid(), config }),
]);
const safe = text
  .min(1)
  .refine(
    (s) =>
      !/(?:secret|credential|password|passwd|token|private.?key|api.?key|service.?account|\.env|\.pem|\.key|id_rsa|gsk_|gh[pousr]_|AIza|\bsk-|AKIA|[A-Za-z0-9_]{36,})/i.test(
        s,
      ),
  );
const tag = safe.max(48).regex(/^[\w.+#/ -]+$/);
const evidence = safe
  .max(180)
  .regex(/^[\w@()[\]-][\w@()[\].-]*(?:\/[\w@()[\]-][\w@()[\].-]*)*$/)
  .refine((p) => !p.includes(".."));
const label = safe.max(140).regex(/^[\w@()[\]. /-]+$/);
const fields = {
  metrics: z
    .strictObject({
      version: z.literal(2),
      investigation: packet.optional(),
      eligible: z.int().nonnegative(),
      selected: z.int().positive(),
      analyzed: z.int().positive(),
      excluded: z.int().nonnegative(),
      partial: z.int().nonnegative(),
      modules: z.array(label).max(40),
      groups: z.array(label).max(40),
      warnings: z.array(label).max(8),
      imports: z
        .array(
          z
            .string()
            .max(100)
            .refine(
              (s) =>
                s.split(" -> ").length === 2 &&
                s.split(" -> ").every((p) => evidence.safeParse(p).success),
            ),
        )
        .max(12),
    })
    .optional(),
  name: safe.max(80).regex(/^[\w-][\w. -]*$/),
  languages: z.array(tag).max(48),
  frameworks: z.array(tag).max(48),
  coverage: z
    .strictObject({ selected: z.int().positive(), total: z.int().positive() })
    .refine((c) => c.selected <= c.total),
  findings: z
    .array(
      z.strictObject({
        title: safe.max(120).regex(/^[\w ./+:#()[\]{}*-]+$/),
        path: evidence,
        line: z.int().positive(),
      }),
    )
    .max(40),
};
export const transfer = z.strictObject({
  ...fields,
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
});
export const project = z.strictObject({ ...fields, id: z.uuid() });
export type Project = z.infer<typeof project>;
export const presentation = z.strictObject({
  id: z.uuid(),
  projectId: z.uuid(),
  repository: fields.name,
  title,
  status: z.enum(["configuration", "draft", "completed"]),
  slideCount: z.int().positive().nullable(),
  updatedAt: z.iso.datetime({ offset: true }),
  config: config.nullable(),
});
export type Presentation = z.infer<typeof presentation>;
