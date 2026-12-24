import { useRef, useState, type PointerEvent } from "react";
import type {
  Deck,
  Slide,
  Element,
} from "@/modules/presentation-documents/schema";
import { SlideView } from "./SlideView";
import s from "./viewer.module.css";
type Props = {
  deck: Deck;
  slide: Slide;
  selected?: Element;
  select: (id: string) => void;
  update: (e: Element) => void;
  focus: () => void;
};
const clamp = (n: number, max: number) => Math.min(max, Math.max(0, n));
export function Canvas({
  deck,
  slide,
  selected,
  select,
  update,
  focus,
}: Props) {
  const drag = useRef<{
    start: Element;
    x: number;
    y: number;
    resize: boolean;
  } | null>(null);
  const [preview, setPreview] = useState<Element | null>(null);
  const current = preview ?? selected;
  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button !== 0) return;
    const node = e.target as HTMLElement;
    const resize = node.hasAttribute("data-resize");
    const id = node.closest("[data-element]")?.getAttribute("data-element");
    const start = resize ? selected : slide.elements.find((t) => t.id === id);
    select(start?.id ?? "");
    if (!start) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = { start, x: e.clientX, y: e.clientY, resize };
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const { start: t, x, y, resize } = drag.current;
    const scale = deck.width / e.currentTarget.getBoundingClientRect().width;
    const dx = (e.clientX - x) * scale,
      dy = (e.clientY - y) * scale;
    const snap = (n: number, max: number) =>
      !e.altKey && Math.abs(n - max / 2) < 4 * scale ? max / 2 : clamp(n, max);
    if (!resize)
      setPreview({
        ...t,
        x: snap(t.x + dx, deck.width - t.width),
        y: snap(t.y + dy, deck.height - t.height),
      });
    else if (t.type === "image") {
      const ratio = t.width / t.height;
      const w = Math.min(
        deck.width - t.x,
        (deck.height - t.y) * ratio,
        Math.max(24, t.width + (Math.abs(dx) > Math.abs(dy) ? dx : dy * ratio)),
      );
      setPreview({ ...t, width: w, height: w / ratio });
    } else
      setPreview({
        ...t,
        width: Math.min(deck.width - t.x, Math.max(40, t.width + dx)),
        height: Math.min(deck.height - t.y, Math.max(20, t.height + dy)),
      });
  }
  function end() {
    drag.current = null;
    setPreview(null);
  }
  return (
    <div
      className={s.surface}
      role="group"
      aria-label="Slide preview"

      onPointerDown={down}
      onPointerMove={move}
      onPointerCancel={end}
      onPointerUp={() => {
        if (preview) update(preview);
        end();
      }}
      onDoubleClick={() => {
        if (selected?.type === "text") focus();
      }}
    >
      <SlideView
        deckId={deck.id}
        slide={
          preview
            ? {
                ...slide,
                elements: slide.elements.map((t) =>
                  t.id === preview.id ? preview : t,
                ),
              }
            : slide
        }
        width={deck.width}
        height={deck.height}
      />
      {current && (
        <div
          className={s.selection}
          style={{
            left: (current.x / deck.width) * 100 + "%",
            top: (current.y / deck.height) * 100 + "%",
            width: (current.width / deck.width) * 100 + "%",
            height: (current.height / deck.height) * 100 + "%",
          }}
        >
          <span data-resize="true" title="Resize" />
        </div>
      )}
    </div>
  );
}
