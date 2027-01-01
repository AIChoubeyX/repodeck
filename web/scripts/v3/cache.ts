import { z } from "zod";
import { digest } from "../../../cli/src/chunks";
import { canonical, synthesis } from "./knowledge";
import { safe, type Investigation } from "./session";
import { model } from "./model";

export function cacheId(s: Investigation, owner: string) {
  return digest(
    JSON.stringify([
      "v3.0-stage5b.1",
      model,
      owner,
      s.fingerprint,
      s.graphEnabled,
    ]),
  );
}
export function snapshot(s: Investigation, data: z.infer<typeof synthesis>) {
  return {
    data,
    ranges: [...s.aliases.values()].map(({ id, start, end }) => ({
      id,
      start,
      end,
    })),
  };
}
export function restore(s: Investigation, raw: unknown) {
  const { data, ranges } = z
    .strictObject({
      data: synthesis,
      ranges: z
        .array(
          z.strictObject({
            id: z.string(),
            start: z.number().int(),
            end: z.number().int(),
          }),
        )
        .max(320),
    })
    .parse(raw);
  for (const { id, start, end } of ranges) {
    const c = s.registry.graph.chunks.get(id);
    if (!c || start < c.start || end > c.end || start > end)
      throw Error("Stale evidence");
    const content =
      start === c.start && end === c.end
        ? c.content
        : c.content
            .split("\n")
            .slice(start - c.start, end - c.start + 1)
            .join("\n");
    if (!safe(content + " " + c.path)) throw Error("Unsafe cached range");
    s.register({
      id,
      start,
      end,
      path: c.path,
      content,
      tokens: c.tokens,
    });
  }
  return { knowledge: canonical(s, data), data };
}
