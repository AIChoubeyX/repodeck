"use client";
import type { Edit } from "@/modules/presentation-documents/edit";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  CloudCheck,
  FileCode2,
  NotebookPen,
} from "lucide-react";
import type { Deck } from "@/modules/presentation-documents/schema";
import { SlideView } from "./SlideView";
import s from "./viewer.module.css";

export function DraftViewer({
  deck: initial,
  repository,
  title,
}: {
  deck: Deck;
  repository: string;
  title: string;
}) {
  const deck = initial;
  const [state, setState] = useState("");
  const saving = state === "Saving…";
  async function edit(
    operation: Edit["operation"],
    target?: number,
    source = index,
  ) {
    if (saving) return;
    const request: Edit = {
      action: "slides",
      id: deck.id,
      revision: deck.revision,
      slide: deck.slides[source].id,
      operation,
      target,
    };
    setState("Saving…");
    try {
      const response = await fetch("/api/v1/presentations", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-repodeck-request": "session",
        },
        body: JSON.stringify(request),
      });
      if (!response.ok) throw Error();
      window.history.replaceState(
        null,
        "",
        "#" +
          ("slide-" +
            (target ??
              Math.min(
                source +
                  Number(operation === "after" || operation === "duplicate"),
                deck.slides.length -
                  Number(operation === "delete") -
                  Number(operation === "delete"),
              ))),
      );
      window.location.reload();
    } catch {
      setState("Could not save. Reload to check the latest revision.");
    }
  }
  const [index, setIndex] = useState(0);
  useEffect(() => {
    const pos = Number(location.hash.split("slide-")[1]);
    if (Number.isInteger(pos) && pos >= 0 && pos < deck.slides.length)
      requestAnimationFrame(() => setIndex(pos));
  }, [deck]);
  const rail = useRef<HTMLElement>(null);
  const slide = deck.slides[index]!;
  const evidence = deck.evidence.filter((e) =>
    slide.evidenceIds.includes(e.id),
  );
  function show(target: number) {
    if (target < 0 || target >= deck.slides.length) return;
    setIndex(target);
    rail.current
      ?.querySelectorAll("button")
      [target]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  return (
    <section
      className={s.viewer}
      aria-label="Draft presentation"
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const target = index + (e.key === "ArrowRight" ? 1 : -1);
          show(target);
          if (rail.current?.contains(e.target as Node))
            rail.current
              .querySelectorAll("button")
              [target]?.focus({ preventScroll: true });
        }
      }}
    >
      <header className={s.heading}>
        <Link href="/dashboard">
          <ArrowLeft size={16} />
          Dashboard
        </Link>
        <span className={s.tag}>Draft</span>
        <span className={s.saved}>
          <CloudCheck size={16} />
          Saved · Revision {deck.revision}
        </span>
      </header>
      <div className={s.title}>
        <h1>{title}</h1>
        <p>
          {repository} <span>·</span>{" "}
          {deck.mode === "ai" ? "AI-assisted" : "Deterministic"} <span>·</span>{" "}
          {deck.template} <span>·</span> {deck.aspect}
        </p>
      </div>
      <div className={s.layout}>
        <nav aria-label="Slide thumbnails" className={s.rail} ref={rail}>
          {deck.slides.map((item, i) => (
            <button
              key={item.id}
              draggable={!saving}
              onDragStart={(e) =>
                e.dataTransfer.setData("application/x-repodeck", String(i))
              }
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => {
                e.preventDefault();
                const from = e.dataTransfer.getData("application/x-repodeck");
                if (/^\d+$/.test(from) && deck.slides[Number(from)])
                  void edit("move", i, Number(from));
              }}
              type="button"
              aria-label={"Slide " + (i + 1) + ", " + item.type}
              aria-current={i === index ? "true" : undefined}
              onClick={() => show(i)}
            >
              <span>{String(i + 1).padStart(2, "0")}</span>
              <div aria-hidden="true">
                <SlideView
                  slide={item}
                  width={deck.width}
                  height={deck.height}
                />
              </div>
            </button>
          ))}
        </nav>
        <div className={s.stage}>
          <div className={s.canvas}>
            <div
              role="group"
              aria-label="Slide preview"
              style={{ maxWidth: (62 * deck.width) / deck.height + "vh" }}
            >
              <SlideView
                slide={slide}
                width={deck.width}
                height={deck.height}
              />
            </div>
          </div>
          <div className={s.pager}>
            <button
              aria-label="Previous slide"
              disabled={!index}
              onClick={() => show(index - 1)}
            >
              <ChevronLeft size={19} />
            </button>
            <span aria-live="polite">
              Slide {index + 1} / {deck.slides.length}
            </span>
            <button
              aria-label="Next slide"
              disabled={index === deck.slides.length - 1}
              onClick={() => show(index + 1)}
            >
              <ChevronRight size={19} />
            </button>
          </div>
        </div>
        <aside className={s.inspector}>
          <section>
            <h2>Manage slides</h2>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              {(
                [
                  "before",
                  "after",
                  "duplicate",
                  "delete",
                  "up",
                  "down",
                ] as const
              ).map((action, i) => (
                <button
                  key={action}
                  type="button"
                  className="rd-btn rd-secondary"
                  disabled={
                    saving ||
                    (i < 3 && deck.slides.length >= 60) ||
                    (i === 3 && deck.slides.length === 1) ||
                    (i === 4 && !index) ||
                    (i === 5 && index === deck.slides.length - 1)
                  }
                  onClick={() => {
                    if (action === "delete" && !confirm("Delete this slide?"))
                      return;
                    if (action === "up" || action === "down")
                      void edit("move", index + (action === "up" ? -1 : 1));
                    else void edit(action);
                  }}
                >
                  {
                    [
                      "Blank before",
                      "Blank after",
                      "Duplicate",
                      "Delete",
                      "Move up",
                      "Move down",
                    ][i]
                  }
                </button>
              ))}
            </div>
            <p role="status">{state}</p>
          </section>
          <section>
            <h2>
              <NotebookPen size={17} />
              Speaker notes
            </h2>
            <p>{slide.notes || "No notes for this slide."}</p>
          </section>
          <section>
            <h2>
              <FileCode2 size={17} />
              Repository evidence
            </h2>
            {evidence.length ? (
              <ul>
                {evidence.map((e) => (
                  <li key={e.id}>
                    {e.title}
                    <code>
                      {e.path}
                      {e.id.startsWith("edge") ? " (module)" : ":" + e.line}
                    </code>
                  </li>
                ))}
              </ul>
            ) : (
              <p>No source references for this slide.</p>
            )}
            {deck.evidence.length > 0 && (
              <details>
                <summary>All references ({deck.evidence.length})</summary>
                <ul>
                  {deck.evidence.map((e) => (
                    <li key={e.id}>
                      {e.title}
                      <code>
                        {e.path}
                        {e.id.startsWith("edge") ? " (module)" : ":" + e.line}
                      </code>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </section>
        </aside>
      </div>
    </section>
  );
}
