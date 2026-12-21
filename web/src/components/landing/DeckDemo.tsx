"use client";
import { useState } from "react";
import {
  ChevronLeft,
  ChevronRight,
  Check,
  GitBranch,
  Layers,
  Terminal,
  Boxes,
  Database,
} from "lucide-react";

const slides = [
  {
    title: "Atlas API",
    sub: "Architecture overview",
    meta: "ENGINEERING   /   DESIGN REVIEW",
    Icon: Layers,
  },
  {
    title: "Request flow",
    sub: "From gateway to service",
    meta: "ARCHITECTURE   /   ROUTING",
    Icon: Boxes,
  },
  {
    title: "Data model",
    sub: "Projects, teams and keys",
    meta: "STORAGE   /   RELATIONSHIPS",
    Icon: Database,
  },
] as const;

// A deterministic family of cubic curves makes a fine, print-like contour map.
function Contours({ variant }: { variant: number }) {
  return (
    <svg
      className="rd-art"
      viewBox="0 0 800 450"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden
    >
      <defs>
        <linearGradient id="sheet" x1="0" y1="0" x2="1" y2="1">
          <stop stopColor="#ede8ff" />
          <stop offset=".56" stopColor="#c7b8ff" />
          <stop offset="1" stopColor="#9478ed" />
        </linearGradient>
        <linearGradient id="flow" x1=".15" y1=".3" x2=".8" y2="1">
          <stop stopColor="#a484ff" />
          <stop offset=".52" stopColor="#7443dc" />
          <stop offset="1" stopColor="#33146c" />
        </linearGradient>
        <linearGradient id="tide" x1="0" y1=".4" x2="1" y2=".7">
          <stop stopColor="#9064fb" />
          <stop offset=".55" stopColor="#5532cb" />
          <stop offset="1" stopColor="#211452" />
        </linearGradient>
      </defs>
      <rect width="800" height="450" fill="url(#sheet)" />
      <g
        transform={
          [
            "",
            "translate(105 -80) rotate(12 550 110)",
            "translate(10 80) rotate(-14 600 140)",
          ][variant]
        }
      >
        <path
          fill="url(#flow)"
          d="M-200 320 C240 320 425 500 520 165 S750 90 1100 -195 V700 H-200Z"
        />
        {Array.from({ length: 48 }, (_, i) => (
          <path
            key={i}
            fill="none"
            stroke="#efe4ff"
            strokeOpacity=".65"
            strokeWidth="1.4"
            d={`M-200 ${320 + i * 3} C240 ${320 + i * 6} ${425 + i * 5} ${500 - i * 5} ${520 + i * 7} ${165 + i * 5} S750 ${90 + i * 10} 1100 ${-195 + i * 9}`}
          />
        ))}
        <path
          fill="url(#tide)"
          d="M-200 515 C280 460 300 175 615 305 S850 -85 1100 32 V700 H-200Z"
        />
        {Array.from({ length: 46 }, (_, i) => (
          <path
            key={i}
            fill="none"
            stroke="#d8c6ff"
            strokeOpacity=".62"
            strokeWidth="1.3"
            d={`M-200 ${515 + i * 6} C280 ${460 + i * 8} ${300 + i * 6} ${175 + i * 6} ${615 + i * 3} ${305 + i * 4} S850 ${-85 + i * 10} 1100 ${32 + i * 6}`}
          />
        ))}
      </g>
    </svg>
  );
}

export default function DeckDemo() {
  const [index, setIndex] = useState(0);
  const { title, sub, meta, Icon } = slides[index];
  return (
    <div
      className="rd-demo"
      role="region"
      aria-label="Sample presentation preview"
    >
      <div className="rd-stacked">
        <div className="rd-cover" key={index}>
          <Contours variant={index} />
          <div className="rd-slide-info" aria-live="polite" aria-atomic="true">
            <span>
              <Icon aria-hidden />
              {meta}
            </span>
            <strong>{title}</strong>
            <p>{sub}</p>
          </div>
          <b className="rd-slide-no">0{index + 1}</b>
        </div>
      </div>
      <div className="rd-terminal">
        <div className="rd-terminal-top">
          <i aria-hidden />
          <span>
            <Terminal size={14} aria-hidden />
            atlas-api
          </span>
          <GitBranch size={13} aria-hidden />
        </div>
        <div className="rd-command">
          <span>❯</span> repodeck init <em>Example</em>
        </div>
        {[
          "Approve terminal",
          "Review local scan",
          "Transfer approved findings",
        ].map((s) => (
          <div key={s} className="rd-output">
            <Check aria-hidden size={14} />
            {s}
          </div>
        ))}
      </div>
      <div className="rd-controls">
        <span>
          Sample <b>0{index + 1}</b> / 03
        </span>
        <button
          aria-label="Previous slide"
          onClick={() => setIndex((index + slides.length - 1) % slides.length)}
        >
          <ChevronLeft size={17} aria-hidden />
        </button>
        <button
          aria-label="Next slide"
          onClick={() => setIndex((index + 1) % slides.length)}
        >
          <ChevronRight size={17} aria-hidden />
        </button>
      </div>
    </div>
  );
}
