import { PDFDocument, StandardFonts, rgb, type PDFImage } from "pdf-lib";
import { layout, type ExportData } from "./layout";
function color(hex: string) {
  const n = parseInt(hex.replace("#", ""), 16);
  return rgb((n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255);
}
export async function pdf({ deck, assets }: ExportData) {
  const doc = await PDFDocument.create();
  const images = new Map<string, PDFImage>();
  for (const [id, url] of assets) images.set(id, await doc.embedPng(url));
  const fonts = new Map<string, ReturnType<typeof doc.embedStandardFont>>();
  for (const slide of deck.slides) {
    const page = doc.addPage([deck.width * 0.6, 540]);
    page.drawRectangle({
      width: page.getWidth(),
      height: 540,
      color: color(slide.background),
    });
    for (const e of slide.elements) {
      const x = e.x * 0.6,
        y = (deck.height - e.y - e.height) * 0.6,
        width = e.width * 0.6,
        height = e.height * 0.6;
      const rect = { x, y, width, height };
      if (e.type === "image") {
        page.drawImage(images.get(e.assetId!)!, rect);
        continue;
      }
      if (e.style.fill) {
        const fill = color(e.style.fill);
        if (e.type === "shape")
          page.drawEllipse({
            x: x + width / 2,
            y: y + height / 2,
            xScale: width / 2,
            yScale: height / 2,
            color: fill,
          });
        else if (e.type === "connector")
          page.drawSvgPath(
            "M0 " +
              height * 0.4 +
              " H" +
              width * 0.7 +
              " V0 L" +
              width +
              " " +
              height / 2 +
              " L" +
              width * 0.7 +
              " " +
              height +
              " V" +
              height * 0.6 +
              " H0Z",
            { x, y: y + height, color: fill },
          );
        else page.drawRectangle({ ...rect, color: fill });
      }
      if (!e.content) continue;
      const t = layout(e);
      const family =
        t.font === "Georgia"
          ? "Times"
          : t.font === "Courier New"
            ? "Courier"
            : "Helvetica";
      const face =
        family +
        (t.bold || t.italic
          ? "-" +
            (t.bold ? "Bold" : "") +
            (t.italic ? (family === "Times" ? "Italic" : "Oblique") : "")
          : family === "Times"
            ? "-Roman"
            : "");
      if (!fonts.has(face))
        fonts.set(face, doc.embedStandardFont(face as StandardFonts));
      const font = fonts.get(face)!;
      const size = t.size * 0.6,
        leading = size * 1.22;
      for (const [i, line] of t.lines.entries()) {
        if (!line) continue;
        const baseline =
          y +
          (height + t.lines.length * leading) / 2 -
          i * leading -
          size * 0.96;
        const max = Math.max(1, width - 4.8);
        const left = (w: number) =>
          x +
          (t.align === "center"
            ? (width - w) / 2
            : t.align === "right"
              ? width - w - 2.4
              : 2.4);
        let measured;
        try {
          measured = font.widthOfTextAtSize(line, size);
        } catch {
          const canvas = document.createElement("canvas");
          canvas.width = Math.ceil(max * 3);
          canvas.height = Math.ceil(leading * 3);
          const ctx = canvas.getContext("2d")!;
          ctx.font =
            (t.italic ? "italic " : "") +
            (t.bold ? "bold " : "") +
            size * 3 +
            "px sans-serif";
          ctx.fillStyle = "#" + t.color;
          ctx.textAlign = t.align;
          ctx.fillText(
            line,
            t.align === "center"
              ? canvas.width / 2
              : t.align === "right"
                ? canvas.width
                : 0,
            size * 2.88,
            canvas.width,
          );
          page.drawImage(await doc.embedPng(canvas.toDataURL()), {
            x: x + 2.4,
            y: baseline - leading + size * 0.96,
            width: max,
            height: leading,
          });
          continue;
        }
        const scale = Math.min(1, max / Math.max(0.01, measured));
        page.drawText(line, {
          x: left(measured * scale),
          y: baseline,
          font,
          size: size * scale,
          color: color(t.color),
        });
      }
    }
  }
  const bytes = await doc.save();
  return new Blob([new Uint8Array(bytes)], { type: "application/pdf" });
}
