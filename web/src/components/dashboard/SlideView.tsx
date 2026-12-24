"use client";

import { assetURL } from "@/modules/presentation-documents/assets";
import { memo, useLayoutEffect, useRef } from "react";
import type { Element, Slide } from "@/modules/presentation-documents/schema";
import { fitSize, textLines } from "@/modules/templates";

function Label({ element }: { element: Element }) {
  const { x, y, width, height, content, style } = element;
  const size = fitSize(element);
  const lines = textLines(content, width - 8, size, style.font);
  const leading = size * 1.22;
  const start = y + (height - lines.length * leading) / 2 + size * 0.96;
  const center = style.align === "center",
    right = style.align === "right";
  const font =
    style.font === "monospace"
      ? "var(--rd-mono, monospace)"
      : style.font === "Georgia"
        ? "Georgia, serif"
        : (style.font && style.font !== "Inter" ? style.font + ", " : "") +
          '"Inter Variable", Arial, sans-serif';
  const ref = useRef<SVGTextElement>(null);
  // Local fonts can differ from composition metrics. Only compress a line
  // when its measured glyphs extend beyond the canonical text box.
  useLayoutEffect(() => {
    const group = ref.current;
    if (!group) return;
    function fit() {
      for (const line of group!.querySelectorAll("tspan")) {
        line.removeAttribute("textLength");
        if (line.getComputedTextLength() > width - 8)
          line.setAttribute("textLength", String(Math.max(1, width - 8)));
      }
    }
    fit();
    let active = true;
    void document.fonts.ready.then(() => {
      if (active) fit();
    });
    return () => {
      active = false;
    };
  }, [content, width, size, font, style.weight]);
  return (
    <text
      ref={ref}
      fill={style.color ?? "#151525"}
      fontFamily={font}
      fontSize={size}
      fontStyle={style.italic ? "italic" : "normal"}
      fontWeight={style.weight ?? 400}
      textAnchor={center ? "middle" : right ? "end" : "start"}
    >
      {lines.map((line, i) => (
        <tspan
          key={i}
          x={x + (center ? width / 2 : right ? width - 4 : 4)}
          y={start + i * leading}
          lengthAdjust="spacingAndGlyphs"
        >
          {line}
        </tspan>
      ))}
    </text>
  );
}

function Graphic({ element, deckId }: { element: Element; deckId?: string }) {
  const { type, x, y, width: w, height: h, style, content } = element;
  const fill = style.fill ?? "none";
  switch (type) {
    case "text":
      return <Label element={element} />;
    case "shape":
      return (
        <ellipse
          cx={x + w / 2}
          cy={y + h / 2}
          rx={w / 2}
          ry={h / 2}
          fill={fill}
        />
      );
    case "connector":
      return (
        <path
          transform={`translate(${x} ${y}) scale(${w / 60} ${h / 24})`}
          fill={fill}
          d="M0 10H42V0L60 12L42 24V14H0Z"
        />
      );
    case "image":
      return deckId && element.assetId ? (
        <image
          href={assetURL(deckId, element.assetId)}
          x={x}
          y={y}
          width={w}
          height={h}
          preserveAspectRatio="xMidYMid meet"
        />
      ) : null;
    default:
      return (
        <>
          <rect
            x={x}
            y={y}
            width={w}
            height={h}
            rx={style.radius ?? 0}
            fill={fill}
          />
          {content && <Label element={element} />}
        </>
      );
  }
}

export const SlideView = memo(function SlideView({
  deckId,
  slide,
  width,
  height,
}: {
  deckId?: string;
  slide: Slide;
  width: number;
  height: number;
}) {
  const description = slide.elements
    .map((el) => el.content)
    .filter(Boolean)
    .join(" • ");
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      style={{ display: "block", width: "100%", height: "auto" }}
      role="img"
      aria-label={description || slide.type}
    >
      <rect width={width} height={height} fill={slide.background} />
      {[...slide.elements]
        .sort((a, b) => a.z - b.z)
        .map((el) => (
          <g key={el.id} data-element={el.id}>
            <Graphic deckId={deckId} element={el} />
          </g>
        ))}
    </svg>
  );
});
