import type {
  Element,
  PlanSlide,
  Slide,
} from "@/modules/presentation-documents/schema";
import type { Config } from "@/modules/projects/schema";

export const premiumDesigns = [
  "Bento Studio",
  "Editorial Pro",
  "Blueprint",
  "Pitch Deck Pro",
  "Research Modern",
] as const;
const mono = "monospace";
const white = "#ffffff";
const number = (n: number) => String(n).padStart(2, "0");

// Estimate in ems for deterministic line breaks on the server and browser.
// Long paths can break mid-word. Keep the canonical content intact.
function advance(char: string, fixed: boolean) {
  if (char.codePointAt(0)! > 255) return 1.1;
  if (fixed) return 0.64;
  if (/[WM@%]/.test(char)) return 1.02;
  if (/[ilI!.,' :;|]/.test(char)) return 0.35;
  return /[A-Z0-9]/.test(char) ? 0.75 : 0.62;
}
export function textLines(
  content: string,
  width: number,
  size: number,
  font?: string,
) {
  if (content.includes("\n"))
    return content
      .split("\n")
      .flatMap((line): string[] =>
        line.trim() ? textLines(line, width, size, font) : [""],
      );
  const lines: string[] = [];
  let line = "",
    used = 0;
  const limit = width / size;
  for (const word of content.trim().split(/\s+/)) {
    const letters = Array.from(word);
    const widths = letters.map((char) => advance(char, font === mono));
    if (line && used + 0.65 + widths.reduce((a, b) => a + b, 0) > limit) {
      lines.push(line);
      line = "";
      used = 0;
    }
    if (line) {
      line += " ";
      used += advance(" ", font === mono);
    }
    letters.forEach((char, i) => {
      if (line && used + widths[i] > limit) {
        lines.push(line);
        line = "";
        used = 0;
      }
      line += char;
      used += widths[i];
    });
  }
  if (line) lines.push(line);
  return lines;
}

export function fitSize(e: Element) {
  let size = e.style.size ?? 24;
  while (
    size > 1 &&
    textLines(e.content, e.width - 8, size, e.style.font).length * size * 1.22 >
      e.height
  )
    size--;
  return size;
}
export function compose(plan: PlanSlide[], config: Config): Slide[] {
  const w = config.aspect === "16:9" ? 1600 : 1200;
  const terminal = config.template === "Midnight Terminal";
  const corporate = config.template === "Modern Corporate";
  const minimal = config.template === "Developer Minimal";
  if (!minimal && !terminal && !corporate)
    throw new Error("Unsupported template");
  const pad = terminal ? 70 : corporate ? 56 : 80;
  return plan.map(({ type, title, items, notes, evidenceIds }, index) => {
    const id = "slide-" + (index + 1);
    const elements: Element[] = [];
    const cover = type === "title",
      closing = type === "conclusion";
    const dark = terminal || (minimal && closing);
    const accent = terminal
      ? "#65ffd0"
      : corporate
        ? "#047773"
        : closing
          ? "#c5baff"
          : "#5744df";
    const ink = dark ? "#f3f5ff" : corporate ? "#062c45" : "#161623";
    const bg = terminal
      ? "#09121b"
      : closing && minimal
        ? "#1a1740"
        : corporate
          ? white
          : "#f8f8f4";
    const rule = terminal ? "#1d3740" : dark ? "#48436e" : "#d0d1db";
    const panel = terminal ? "#112834" : corporate ? "#e8f5f5" : "#e9e7fa";
    const navy = "#082f4b",
      aqua = "#64efd6";
    function add(
      kind: Element["type"],
      x: number,
      y: number,
      width: number,
      height: number,
      style: Element["style"],
      content = "",
      refs: string[] = [],
    ) {
      const z = elements.length;
      elements.push({
        id: id + "-" + (z + 1),
        type: kind,
        x,
        y,
        width,
        height,
        z,
        style,
        content,
        evidenceIds: refs,
      });
    }
    function box(
      x: number,
      y: number,
      width: number,
      height: number,
      fill: string,
      kind: Element["type"] = "rectangle",
      radius = 0,
    ) {
      add(kind, x, y, width, height, { fill, radius });
    }
    function text(
      value: string,
      x: number,
      y: number,
      width: number,
      height: number,
      size: number,
      color = ink,
      weight = 500,
      font = config.font as string,
      align: Element["style"]["align"] = "left",
      refs: string[] = [],
    ) {
      if (!value.trim()) return;
      const longest = Math.max(
        ...value
          .split(/\s+/)
          .map((word) =>
            Array.from(word).reduce(
              (sum, char) => sum + advance(char, font === mono),
              0,
            ),
          ),
      );
      // Prefer intact words; break exceptional identifiers instead of
      // shrinking the entire paragraph to the length of one path.
      const wordSize = Math.floor((width - 8) / longest);
      if (wordSize >= size * 0.6) size = Math.min(size, wordSize);
      while (
        size > 8 &&
        textLines(value, width - 8, size, font).length * size * 1.22 > height
      )
        size--;
      add(
        "text",
        x,
        y,
        width,
        height,
        { size, color, weight, font, align },
        value,
        refs,
      );
    }
    const section = cover ? config.purpose.toUpperCase() : type.toUpperCase();
    const folio = number(index + 1) + " / " + number(plan.length);
    const split = corporate ? Math.round(w * (cover ? 0.61 : 0.36)) : 0;
    let x = pad,
      top = 296,
      width = w - 2 * pad;
    if (corporate) {
      box(0, 0, split, 900, navy);
      box(pad, 60, 64, 8, aqua);
      text(section, pad, 85, split - pad * 2, 80, 22, aqua, 700);
      text(folio, pad, 790, 180, 50, 24, white, 500, mono);
      x = split + pad;
      width = w - x - pad;
      top = 96;
      text(
        title,
        pad,
        cover ? 180 : 175,
        split - 2 * pad,
        cover ? 340 : 530,
        cover ? 98 : 62,
        white,
        700,
        config.font,
        "left",
        evidenceIds,
      );
      if (cover) {
        text(
          items[0] ?? "",
          pad,
          535,
          split - 2 * pad,
          218,
          34,
          "#c9e2eb",
          400,
        );
        // Cut-paper steps in three tones, separate from repository evidence.
        const band = Math.floor((w - split) / 5);
        for (let i = 0; i < 5; i++) {
          const left = split + i * band;
          const bandWidth = i === 4 ? w - left : band + 1;
          box(left, 0, bandWidth, 900, "#d5f6ef");
          box(left, 500 - i * 86, bandWidth, 400 + i * 86, "#22c8b1");
          box(left, 730 - i * 76, bandWidth, 170 + i * 76, accent);
        }
      } else {
        box(0, 886, split, 14, aqua);
        box(split, 886, w - split, 14, accent);
      }
    } else {
      if (terminal) {
        for (let i = 80; i < w; i += 80) box(i, 0, 1, 900, "#11232e", "line");
        for (let i = 80; i < 900; i += 80) box(0, i, w, 1, "#11232e", "line");
        for (let i = 0; i < 3; i++)
          box(
            pad + 25 * i,
            66,
            14,
            14,
            [accent, "#56b5bf", "#295867"][i],
            "shape",
          );
        text(
          "$ " + section,
          pad + 94,
          46,
          width - 304,
          54,
          23,
          accent,
          600,
          mono,
        );
      } else {
        box(pad, 53, 25, 25, accent, "shape");
        text(section, pad + 46, 41, width - 250, 50, 22, ink, 650);
      }
      text(folio, w - pad - 190, 42, 190, 55, 24, accent, 600, mono, "right");
      box(pad, 115, width, 2, rule, "line");
      if (cover) {
        const art = w === 1600 ? 410 : 310;
        const tx = width - art - 65;
        const compact = title.length <= 24 && (items[0]?.length ?? 0) <= 80;
        text(
          title,
          pad,
          compact ? 255 : 165,
          tx,
          compact ? 265 : 380,
          terminal ? 100 : 112,
          ink,
          730,
          config.font,
          "left",
          evidenceIds,
        );
        text(
          items[0] ?? "",
          pad,
          compact ? 530 : 565,
          tx,
          compact ? 175 : 240,
          38,
          terminal ? "#bbd5de" : "#545465",
          420,
        );
        const left = w - pad - art;
        if (terminal) {
          box(left, 480 - art / 2, art, art, "#103637", "rectangle", 18);
          text(
            ">_",
            left + 10,
            365,
            art - 20,
            230,
            160,
            accent,
            700,
            mono,
            "center",
          );
        } else {
          for (let i = 0; i < 6; i++) {
            box(left, 220 + i * 66, art, 186, bg, "shape");
            box(left, 235 + i * 66, art, 172, accent, "shape");
          }
        }
        box(pad, 838, width, 2, rule, "line");
      } else {
        text(
          title,
          pad,
          133,
          width,
          148,
          66,
          ink,
          700,
          config.font,
          "left",
          evidenceIds,
        );
      }
    }
    if (!cover && items.length) {
      const n = items.length;
      const height = (corporate ? 805 : 835) - top;
      const grid =
        (type === "stack" && !terminal) || (type === "feature" && !corporate);
      const cols = grid && n > 1 && (!corporate || w === 1600) ? 2 : 1;
      const rows = Math.ceil(n / cols);
      const stride = Math.floor(height / rows);
      const cell = Math.floor((width + 24) / cols) - 24;
      items.forEach((item, i) => {
        const row = Math.floor(i / cols),
          left = x + (i % cols) * (cell + 24);
        const y = top + row * stride,
          h = stride - 20;
        const refs = evidenceIds;
        if (
          type === "workflow" ||
          type === "comparison" ||
          type === "highlight" ||
          type === "future" ||
          type === "overview"
        ) {
          const workflow = type === "workflow";
          const inset = workflow ? 106 : 34;
          const label =
            type === "overview"
              ? item.startsWith("Owner context")
                ? "OWNER"
                : i === n - 1
                  ? "OBJECTIVE"
                  : "SCOPE"
              : type === "comparison"
                ? i === 0
                  ? "STRENGTH"
                  : i === n - 1
                    ? "LIMIT"
                    : "EVIDENCE"
                : type === "future"
                  ? "PROPOSAL " + number(i + 1)
                  : "DETAIL " + number(i + 1);
          if (workflow) {
            if (i < n - 1) box(left + 38, y + h / 2, 4, stride, rule, "line");
            box(left, y + h / 2 - 40, 80, 80, accent, "shape");
            text(
              number(i + 1),
              left,
              y + h / 2 - 35,
              80,
              70,
              28,
              terminal ? bg : white,
              700,
              mono,
              "center",
            );
            box(left + inset, y, cell - inset, h, panel, "rectangle", 10);
            text(
              item,
              left + inset + 24,
              y + 8,
              cell - inset - 48,
              h - 16,
              n > 2 ? 35 : 44,
              ink,
              600,
              config.font,
              "left",
              refs,
            );
          } else {
            box(left, y, cell, 2, rule, "line");
            box(left, y + 18, 8, h - 30, accent);
            text(
              label,
              left + inset,
              y + 10,
              cell - inset,
              36,
              21,
              accent,
              700,
              mono,
            );
            text(
              item,
              left + inset,
              y + 48,
              cell - inset,
              h - 52,
              n > 2 ? 34 : 42,
              ink,
              600,
              config.font,
              "left",
              refs,
            );
          }
        } else if (type === "architecture") {
          const parts = item.split(" -> ");
          const linked = parts.length === 2 && parts.every(Boolean);
          const nodeW = linked ? Math.floor((width - 84) / 2) : width;
          const nodeH = Math.min(h, 174);
          const nodeY = y + Math.floor((h - nodeH) / 2);
          if (linked)
            box(
              left + nodeW + 12,
              nodeY + Math.floor(nodeH / 2) - 12,
              60,
              24,
              accent,
              "connector",
            );
          (linked ? parts : [item]).forEach((part, j) => {
            const px = left + j * (nodeW + 84);
            add(
              "node",
              px,
              nodeY,
              nodeW,
              nodeH,
              { fill: panel, radius: terminal ? 6 : 14 },
              "",
              refs,
            );
            text(
              part,
              px + 14,
              nodeY + 6,
              nodeW - 28,
              nodeH - 12,
              30,
              ink,
              550,
              mono,
              "center",
              refs,
            );
          });
        } else if (terminal && type === "stack") {
          const cy = y + Math.floor(h / 2);
          box(left + 29, y, 2, stride, "#256966", "line");
          box(left + 19, cy - 11, 22, 22, accent, "shape");
          box(left + 72, y, cell - 72, h, panel, "rectangle", 8);
          text(
            item,
            left + 100,
            y + 6,
            cell - 130,
            h - 12,
            42,
            ink,
            600,
            mono,
            "left",
            refs,
          );
        } else if (minimal && type === "feature") {
          box(left, y, cell, 2, rule, "line");
          text(number(i + 1), left, y + 15, 120, 72, 55, accent, 650, mono);
          text(
            item,
            left,
            y + 96,
            cell - 15,
            h - 100,
            41,
            ink,
            600,
            config.font,
            "left",
            refs,
          );
        } else if (grid) {
          box(left, y, cell, h, panel, "rectangle", terminal ? 6 : 0);
          box(left, y, corporate ? 9 : 70, corporate ? h : 6, accent);
          text(
            (terminal ? "// " : "") + number(i + 1),
            left + 30,
            y + 18,
            140,
            44,
            26,
            accent,
            650,
            mono,
          );
          text(
            item,
            left + 30,
            y + 65,
            cell - 60,
            h - 80,
            n < 3 ? 50 : 37,
            ink,
            600,
            config.font,
            "left",
            refs,
          );
        } else {
          box(left, y, cell, 2, rule, "line");
          const label = terminal ? ">" : number(i + 1);
          const gutter = terminal ? 66 : corporate ? 86 : 130;
          text(
            label,
            left,
            y + 8,
            gutter - 8,
            h,
            corporate ? 38 : terminal ? 50 : 68,
            accent,
            650,
            terminal ? mono : config.font,
          );
          text(
            item,
            left + gutter,
            y + 10,
            cell - gutter,
            h - 4,
            closing ? 54 : n === 1 ? 60 : 40,
            ink,
            closing ? 650 : 500,
            config.font,
            "left",
            refs,
          );
        }
      });
    }
    return {
      id,
      type,
      layout:
        (minimal ? "minimal" : terminal ? "terminal" : "corporate") +
        "-" +
        type,
      background: bg,
      elements,
      notes,
      evidenceIds,
    };
  });
}
