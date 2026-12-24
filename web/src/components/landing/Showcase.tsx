"use client";
import { useState, type CSSProperties } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  FileText,
  Folder,
  Code,
  Presentation,
  Download,
  Pencil,
  Terminal,
  Check,
  Database,
  Layers,
  Flower,
  Package,
  ListFilter,
} from "lucide-react";
import s from "./Showcase.module.css";

const colors = [
  "#9fc3d3",
  "#c4f044",
  "#fc8d64",
  "#abc3ae",
  "#f5be75",
  "#bce6fb",
];
const steps = [
  ["Inspect repository files", "Open your repository"],
  ["Write technical documentation", "Run repodeck init"],
  ["Plan presentation content", "Approve the connection"],
  ["Draw architecture diagrams", "Configure the presentation"],
  ["Design slides", "Edit generated slides"],
  ["Review and export", "Download"],
];
const projects = [
  [
    "Inventory API",
    "Backend service",
    "How does a stock update reach SQLite?",
    "An Express handler checks the SKU and quantity before writing the item. A second route looks up stock by SKU and returns a 404 when the item is missing.",
    "server.js",
  ],
  [
    "Iris classifier",
    "Machine learning",
    "From measurements to species",
    "A stratified split keeps each species represented in the training and test sets. The pipeline scales the measurements before fitting a logistic regression model.",
    "app.py",
  ],
  [
    "Order checkout",
    "TypeScript",
    "One receipt per order",
    "Checkout checks for an existing receipt before calculating the price and reserving inventory. Repeating the same order ID returns the saved amount.",
    "src/index.ts",
  ],
  [
    "Issue finder",
    "Web application",
    "Search within open issues",
    "The list responds to a title query and an open-only toggle. Turning off the filter brings closed issues back into the search results.",
    "app/page.tsx",
  ],
];
const icons = [Folder, FileText, Layers, Code, Presentation, Download];
function style(i: number) {
  return { "--i": i, "--ink": colors[i % 6] } as CSSProperties;
}
function Start() {
  return (
    <Link className={s.start} href="/dashboard">
      <ArrowUpRight size={18} />
      Get started
    </Link>
  );
}
function Comparison() {
  return (
    <section className={s.comparison}>
      <h2>
        From repository
        <br />
        to presentation
      </h2>
      {[false, true].map((active) => (
        <div className={s.workflow} key={String(active)}>
          <h3>{active ? "With RepoDeck" : "By hand"}</h3>
          {steps.map((step, i) => {
            const Icon = active
              ? [Folder, Terminal, Check, Layers, Pencil, Download][i]
              : icons[i];
            return (
              <div key={i} style={style(i)}>
                <Icon />
                <small>0{i + 1}</small>
                {step[+active]}
              </div>
            );
          })}
        </div>
      ))}

      <div className={s.converge}>
        <h3>
          Your project,
          <br />
          in one place
        </h3>
        <div className={s.orbit}>
          <Layers aria-hidden />
          <strong>Repository</strong>
          {["README", "Source", "Files", "Stack", "Findings", "Structure"].map(
            (x, i) => (
              <span aria-hidden key={x} style={style(i)}>
                {x}
              </span>
            ),
          )}
        </div>
        <h3>
          One editable
          <br />
          presentation
        </h3>
        <div className={s.output}>
          <Layers />
          <span>RepoDeck</span>
        </div>
      </div>
      <div className={s.banner}>
        <h3>
          Start in the terminal.
          <br />
          Finish in your browser.
        </h3>
        <div>
          Run <code>repodeck init</code> in your project folder. Review the
          connection before sharing your source.
          <Start />
        </div>
      </div>
    </section>
  );
}

function Examples() {
  const [index, setIndex] = useState(0);
  const [start, setStart] = useState(0);
  function move(d: number) {
    setIndex((i) => (i + d + projects.length) % projects.length);
  }
  return (
    <section
      id="examples"
      className={s.examples}
      aria-label="Example presentations"
    >
      <h2>Inside sample decks</h2>
      <div
        className={s.track}
        onTouchStart={(e) => setStart(e.touches[0].clientX)}
        onTouchEnd={(e) => {
          const d = start - e.changedTouches[0].clientX;
          if (Math.abs(d) > 45) move(Math.sign(d));
        }}
      >
        {projects.map(([name, category, title, description, file], i) => {
          const Icon = [Database, Flower, Package, ListFilter][i];
          const offset = ((i - index + 5) % 4) - 1;
          return (
            <article
              key={name}
              aria-hidden={offset !== 0}
              style={{
                ...style(i),
                translate: offset * 143 + "%",
                opacity: offset === 2 ? 0 : 1,
              }}
            >
              <div>
                <Icon />
              </div>
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
                <code>{file}</code>
              </div>
              <footer>
                {name}
                <small>{category}</small>
              </footer>
            </article>
          );
        })}
      </div>
      <div className={s.controls}>
        <button aria-label="Previous example" onClick={() => move(-1)}>
          <ArrowLeft />
        </button>
        <span aria-live="polite">0{index + 1} / 04</span>
        <button aria-label="Next example" onClick={() => move(1)}>
          <ArrowRight />
        </button>
      </div>
    </section>
  );
}
export function Showcase() {
  return (
    <div className={s.root}>
      <Comparison />
      <Examples />
    </div>
  );
}
