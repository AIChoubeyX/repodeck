import { assetURL } from "../presentation-documents/assets";
import {
  documentSchema,
  type Deck,
  type Element,
} from "../presentation-documents/schema";
import { fitSize, textLines } from "../templates";
export function layout(e: Element) {
  const size = fitSize(e);
  return {
    size,
    lines: textLines(e.content, e.width - 8, size, e.style.font),
    bold: (e.style.weight ?? 400) >= 600,
    italic: !!e.style.italic,
    align: e.style.align ?? "left",
    font:
      e.style.font === "monospace" ? "Courier New" : (e.style.font ?? "Arial"),
    color: (e.style.color ?? "#151525").slice(1),
  };
}
export async function prepare(source: Deck) {
  const deck = documentSchema.parse(source);
  const assets = new Map<string, string>();
  let bytes = 0;
  for (const slide of deck.slides) {
    slide.elements.sort((a, b) => a.z - b.z);
    for (const e of slide.elements) {
      if (e.type !== "image" || !e.assetId) continue;
      if (!assets.has(e.assetId)) {
        const response = await fetch(assetURL(deck.id, e.assetId), {
          signal: AbortSignal.timeout(15000),
        });
        if (
          !response.ok ||
          response.headers.get("content-type") !== "image/png"
        )
          throw Error("Image unavailable");
        const blob = await response.blob();
        const data = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = reject;
          r.readAsDataURL(blob);
        });
        assets.set(e.assetId, data);
      }
      bytes += assets.get(e.assetId)!.length;
      if (bytes > 40000000) throw Error("Export image budget exceeded");
    }
  }
  return { deck, assets };
}
export type ExportData = Awaited<ReturnType<typeof prepare>>;
