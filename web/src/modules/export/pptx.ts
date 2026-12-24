import PptxGenJS from "pptxgenjs";
import { layout, type ExportData } from "./layout";
export async function pptx({ deck, assets }: ExportData) {
  const file = new PptxGenJS();
  file.defineLayout({ name: "RepoDeck", width: deck.width / 120, height: 7.5 });
  file.layout = "RepoDeck";
  file.title = deck.title;
  file.author = "RepoDeck";
  for (const slide of deck.slides) {
    const page = file.addSlide();
    page.background = { color: slide.background.slice(1) };
    if (slide.notes) page.addNotes(slide.notes);
    for (const e of slide.elements) {
      const pos = {
        x: e.x / 120,
        y: e.y / 120,
        w: e.width / 120,
        h: e.height / 120,
        objectName: e.id,
      };
      if (e.type === "image") {
        page.addImage({ ...pos, data: assets.get(e.assetId!)! });
        continue;
      }
      if (e.style.fill) {
        const color = e.style.fill.slice(1);
        const shape =
          e.type === "connector"
            ? file.ShapeType.rightArrow
            : e.type === "shape"
              ? file.ShapeType.ellipse
              : e.style.radius
                ? file.ShapeType.roundRect
                : file.ShapeType.rect;
        page.addShape(shape, {
          ...pos,
          line: { transparency: 100 },
          fill: { color },
        });
      }
      if (e.content) {
        const t = layout(e);
        page.addText(t.lines.join("\n"), {
          ...pos,
          fontSize: t.size * 0.6,
          fontFace: t.font,
          bold: t.bold,
          italic: t.italic,
          color: t.color,
          align: t.align,
          valign: "middle",
          margin: 0,
          wrap: false,
          fit: "shrink",
          lineSpacing: t.size * 0.732,
          paraSpaceAfter: 0,
          paraSpaceBefore: 0,
        });
      }
    }
  }
  return (await file.write({ outputType: "blob", compression: true })) as Blob;
}
