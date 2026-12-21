"use client";

import { useRef, useState, type CSSProperties } from "react";
import {
  ChevronLeft,
  ChevronRight,
  GitBranch,
  LockKeyhole,
} from "lucide-react";
import { DeckMark } from "./DeckMark";
import s from "./workspace.module.css";

const themes = [
  { name: "Iris", paper: "#ded7ff", ink: "#221646", accent: "#9772ff" },
  { name: "Graphite", paper: "#151825", ink: "#f1f2ff", accent: "#6270da" },
  { name: "Mint", paper: "#c5ebdc", ink: "#103437", accent: "#64bea9" },
];
const counts = [5, 8, 10, 12, 15, 20];
const fonts = ["Inter", "Arial", "Roboto", "Poppins", "Georgia", "Calibri"];
const topics = [
  [
    "The brief",
    "A lightweight service for collecting and routing application events.",
  ],
  ["Event intake", "Clients submit batches to one authenticated API endpoint."],
  [
    "Validation",
    "The API checks the structure of every event before accepting a batch.",
  ],
  ["Delivery", "A queue separates incoming requests from delivery workers."],
  [
    "Data model",
    "Each event carries an identifier, a timestamp and a typed payload.",
  ],
  ["Routing", "The worker reads each event type and selects its destinations."],
  ["Subscriptions", "A destination can subscribe to more than one event type."],
  [
    "Retries",
    "Temporary delivery failures go back into the queue with a delay.",
  ],
  [
    "Ordering",
    "A partition key keeps related events in the same processing lane.",
  ],
  [
    "Deduplication",
    "Workers use the event identifier to recognize repeated deliveries.",
  ],
  ["Storage", "Processed events move to an archive for later inspection."],
  ["Access", "Each API key is scoped to a single workspace."],
  [
    "Observability",
    "Structured logs connect a delivery attempt to its original event.",
  ],
  [
    "Configuration",
    "Workspace settings define the destinations and retry policy.",
  ],
  ["Testing", "Fixtures simulate incoming events and downstream responses."],
  [
    "Local development",
    "An in-memory destination captures events during development.",
  ],
  ["Release workflow", "A staging queue exercises new routes before release."],
  [
    "Future work",
    "Additional destinations could extend the delivery pipeline.",
  ],
  [
    "Summary",
    "One ingest API, a durable queue and independent delivery workers.",
  ],
] as const;

export function SampleDeck() {
  const [title, setTitle] = useState("Relay");
  const [subtitle, setSubtitle] = useState(
    "An event routing service for developers",
  );
  const [count, setCount] = useState(8);
  const [index, setIndex] = useState(0);
  const [font, setFont] = useState("Inter");
  const [theme, setTheme] = useState(themes[0]!);
  const thumbnails = useRef<HTMLElement>(null);
  function show(n: number) {
    setIndex(n);
    const rail = thumbnails.current;
    const button = rail?.querySelectorAll("button")[n];
    if (!rail || !button) return;
    const bounds = rail.getBoundingClientRect();
    const thumb = button.getBoundingClientRect();
    if (thumb.left < bounds.left || thumb.right > bounds.right)
      rail.scrollLeft += thumb.left - bounds.left - 12;
    if (thumb.top < bounds.top || thumb.bottom > bounds.bottom)
      rail.scrollTop += thumb.top - bounds.top - 12;
  }
  const palette = {
    "--paper": theme.paper,
    "--ink": theme.ink,
    "--accent": theme.accent,
    fontFamily:
      font === "Inter"
        ? '"Inter Variable", Inter, sans-serif'
        : font + ", sans-serif",
  } as CSSProperties;

  function slide(n: number) {
    const topic = topics[n - 1];
    const heading = topic ? topic[0] : title.trim() || "Untitled";
    const description = topic ? topic[1] : subtitle;
    return (
      <div className={s.slide} style={palette}>
        <div className={s.folio}>
          SAMPLE PROJECT &nbsp; / &nbsp; {String(n + 1).padStart(2, "0")}
        </div>
        <div className={s.copy}>
          <strong
            style={{
              fontSize:
                heading.length > 34
                  ? "4.5cqw"
                  : heading.length > 16
                    ? "6cqw"
                    : "8.4cqw",
            }}
          >
            {heading}
          </strong>
          <span>{description}</span>
        </div>
        <div className={s.figure}>
          {topic ? (
            <div className={s.diagram}>
              {[1, 2, 3, 4].map((i) => (
                <span
                  key={i}
                  style={{
                    transform: `rotate(${((n % 5) + 1) * i * 4}deg) scale(${1 - i * 0.12})`,
                  }}
                />
              ))}
            </div>
          ) : (
            <DeckMark />
          )}
        </div>
        <div className={s.byline}>
          REPODECK &nbsp; / &nbsp; TECHNICAL OVERVIEW
        </div>
      </div>
    );
  }
  return (
    <>
      <div className={s.studioTitle}>
        <div className={s.line}>
          <h1>Playground</h1>
          <span className={s.badge}>Sample deck</span>
        </div>
        <p>Local preview only. Changes reset on reload.</p>
      </div>
      <div className={s.editor}>
        <nav ref={thumbnails} className={s.rail} aria-label="Sample slides">
          {Array.from({ length: count }, (_, n) => (
            <button
              key={n}
              type="button"
              aria-label={`Slide ${n + 1} – ${topics[n - 1]?.[0] ?? title}`}
              aria-current={n === index ? "step" : undefined}
              onClick={() => show(n)}
            >
              <span>{n + 1}</span>
              <div aria-hidden="true">{slide(n)}</div>
            </button>
          ))}
        </nav>
        <section className={s.canvas} aria-label="Slide preview">
          {slide(index)}
          <div className={s.pager}>
            <button
              type="button"
              aria-label="Previous slide"
              disabled={!index}
              onClick={() => show(index - 1)}
            >
              <ChevronLeft size={18} />
            </button>
            <span aria-live="polite">
              Slide {index + 1} of {count}
            </span>
            <button
              type="button"
              aria-label="Next slide"
              disabled={index === count - 1}
              onClick={() => show(index + 1)}
            >
              <ChevronRight size={18} />
            </button>
          </div>
        </section>
        <section className={s.config} aria-label="Sample settings">
          <h2>Presentation</h2>
          <label>
            Presentation title
            <input
              maxLength={48}
              value={title}
              onChange={(e) => {
                setTitle(e.target.value);
                show(0);
              }}
            />
          </label>
          <label>
            Subtitle
            <textarea
              maxLength={100}
              rows={2}
              value={subtitle}
              onChange={(e) => {
                setSubtitle(e.target.value);
                show(0);
              }}
            />
          </label>
          <label>
            Number of slides
            <select
              value={count}
              onChange={(e) => {
                const n = Number(e.target.value);
                setCount(n);
                show(Math.min(n - 1, index));
              }}
            >
              {counts.map((n) => (
                <option key={n}>{n}</option>
              ))}
            </select>
          </label>
          <label>
            Font
            <select value={font} onChange={(e) => setFont(e.target.value)}>
              {fonts.map((f) => (
                <option key={f}>{f}</option>
              ))}
            </select>
          </label>
          <p>Fonts depend on your device. Format is 16∶9.</p>
          <fieldset>
            <legend>Theme</legend>
            <div className={s.themes}>
              {themes.map((t) => (
                <button
                  key={t.name}
                  type="button"
                  aria-pressed={t.name === theme.name}
                  onClick={() => setTheme(t)}
                >
                  <span style={{ background: t.paper, color: t.ink }}>Aa</span>
                  {t.name}
                </button>
              ))}
              <button
                type="button"
                disabled
                aria-label="Premium themes coming soon"
              >
                <span>
                  <LockKeyhole size={15} />
                </span>
                Pro
              </button>
            </div>
            <p>Premium themes are coming soon.</p>
          </fieldset>
          <div className={s.connection}>
            <div className={s.line}>
              <GitBranch size={17} aria-hidden="true" />
              <h2>No repository connected</h2>
            </div>
            <p>
              Repository linking and generation are upcoming. This example uses
              sample content.
            </p>
          </div>
        </section>
      </div>
    </>
  );
}
