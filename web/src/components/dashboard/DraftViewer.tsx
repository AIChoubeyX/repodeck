"use client";
import { Canvas } from "./Canvas";
import { Properties } from "./Properties";
import { Downloads } from "./Downloads";
import { upload } from "./upload";
import { headers, useDraft } from "./useDraft";
import type { Element } from "@/modules/presentation-documents/schema";
import { applyEdit } from "@/modules/presentation-documents/edit";
import type { Edit } from "@/modules/presentation-documents/edit";
import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlignLeft,
  AlignCenter,
  AlignRight,
  Undo2,
  Redo2,
  PanelLeft,
  PanelRight,
  Play,
  Minus,
  Plus,
  Maximize,
  Ellipsis,
  Trash2,
  MousePointer2,
  Type,
  ImagePlus,
  X,
  Bold,
  Italic,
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
  title: originalTitle,
}: {
  deck: Deck;
  repository: string;
  title: string;
}) {
  const { deck, change, status, travel, canUndo, canRedo, retry } =
    useDraft(initial);
  const [title, setTitle] = useState(originalTitle),
    [renaming, setRenaming] = useState(false),
    [renameError, setRenameError] = useState(false);
  async function rename(field: HTMLInputElement) {
    const value = field.value.trim();
    field.value = value || title;
    if (!value || value === title) return;
    setRenameError(false);
    setRenaming(true);
    try {
      const response = await fetch("/api/v1/presentations", {
        method: "POST",
        headers,
        body: JSON.stringify({ action: "rename", id: deck.id, title: value }),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) throw Error();
      setTitle(value);
    } catch {
      field.value = title;
      setRenameError(true);
    } finally {
      setRenaming(false);
    }
  }
  const [left, setLeft] = useState(true),
    [right, setRight] = useState(true),
    [zoom, setZoom] = useState(100),
    [panel, setPanel] = useState("");
  const preview = useRef<HTMLDialogElement>(null),
    menu = useRef<HTMLDialogElement>(null);
  const [position, setIndex] = useState(0),
    index = Math.min(position, deck.slides.length - 1);
  const [selection, select] = useState(""),
    [state, setState] = useState("");
  const file = useRef<HTMLInputElement>(null),
    input = useRef<HTMLTextAreaElement>(null);
  const [replacing, setReplacing] = useState(false);
  const saving = state === "Uploading image…";
  const slide = deck.slides[index],
    selected = slide.elements.find((e) => e.id === selection);
  const recent = useRef(deck.slides);
  useEffect(() => {
    recent.current = deck.slides;
  }, [deck.slides]);
  function edit(operation: Edit["operation"], target?: number, source = index) {
    try {
      const next = applyEdit(deck, {
        action: "slides",
        id: deck.id,
        revision: deck.revision,
        slide: deck.slides[source].id,
        operation,
        target,
      });
      change(next.slides);
      select("");
      setIndex(
        Math.min(
          target ??
            source + Number(operation === "after" || operation === "duplicate"),
          next.slides.length - 1,
        ),
      );
    } catch {
      setState("This change exceeds the document limits.");
    }
  }
  function setElements(elements: Element[], group = "") {
    change(
      deck.slides.map((s) => (s === slide ? { ...slide, elements } : s)),
      group,
    );
  }
  function update(item: Element, group = "") {
    setElements(
      slide.elements.map((e) => (e.id === item.id ? item : e)),
      group,
    );
  }
  function remove() {
    if (selected) {
      setElements(slide.elements.filter((e) => e !== selected));
      select("");
    }
  }
  function insert(item: Element) {
    if (slide.elements.length >= 80) {
      setState("Slide element limit reached.");
      return;
    }
    setElements([...slide.elements, item]);
    select(item.id);
  }
  function base() {
    return {
      id: crypto.randomUUID(),
      z: Math.max(0, ...slide.elements.map((t) => t.z)) + 1,
      x: 100,
      y: 100,
      edited: true,
      evidenceIds: [],
      style: {},
      content: "",
    };
  }
  async function image(file: File, replace = false) {
    if (saving) return;
    setState("Uploading image…");
    try {
      const asset = await upload(deck.id, file);
      if (recent.current !== deck.slides) {
        setState("Slide changed. Please insert the image again.");
        return;
      }
      const old = replace ? selected : null;
      const item = old ?? base();
      const scale = Math.min(
        (old?.width ?? deck.width / 2) / asset.width,
        (deck.height - item.y) / asset.height,
      );
      const result: Element = {
        ...item,
        type: "image",
        assetId: asset.assetId,
        width: asset.width * scale,
        height: asset.height * scale,
        edited: true,
        evidenceIds: [],
      };
      setState("");
      if (old) update(result);
      else insert(result);
    } catch {
      setState(
        "Upload failed. Use PNG, JPEG or WebP up to 4 MB and 12 MP. Check storage limits.",
      );
    }
  }
  function undo(redo: boolean) {
    select("");
    travel(redo);
  }
  const rail = useRef<HTMLElement>(null);
  const evidence = deck.evidence.filter((e) =>
    slide.evidenceIds.includes(e.id),
  );
  function show(target: number) {
    if (target < 0 || target >= deck.slides.length) return;
    select("");
    setIndex(target);
    rail.current
      ?.querySelectorAll<HTMLButtonElement>("[data-thumb]")
      [target]?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }
  return (
    <section
      className={s.viewer}
      aria-label="Draft presentation"
      tabIndex={-1}
      onPaste={(e) => {
        if (preview.current?.open || menu.current?.open) return;
        if ((e.target as HTMLElement).closest("textarea,input,select")) return;
        const f = e.clipboardData.files[0];
        if (f) {
          e.preventDefault();
          void image(f);
        }
      }}
      onKeyDown={(e) => {
        if (menu.current?.open) return;
        if (preview.current?.open) {
          if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
            e.preventDefault();
            show(index + (e.key === "ArrowRight" ? 1 : -1));
          }
          return;
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (e.target instanceof HTMLInputElement) e.target.blur();
          retry();
          return;
        }

        if (
          (e.target as HTMLElement).closest(
            "textarea,input,select,[contenteditable]",
          )
        )
          return;
        if (
          (e.ctrlKey || e.metaKey) &&
          ["z", "y"].includes(e.key.toLowerCase())
        ) {
          e.preventDefault();
          undo(e.shiftKey || e.key.toLowerCase() === "y");
          return;
        }
        if (e.key === "Escape") {
          select("");
          return;
        }
        if (e.key === "Delete") {
          remove();
          return;
        }
        if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
        if (e.key === "ArrowRight" || e.key === "ArrowLeft") {
          e.preventDefault();
          const target = index + (e.key === "ArrowRight" ? 1 : -1);
          show(target);
          if (rail.current?.contains(e.target as Node))
            rail.current
              .querySelectorAll<HTMLButtonElement>("[data-thumb]")
              [target]?.focus({ preventScroll: true });
        }
      }}
    >
      <header className={s.heading}>
        <Link
          aria-label="Dashboard"
          href="/dashboard"
          onClick={(e) => {
            if (
              (status !== "Saved" || renaming) &&
              !confirm("Leave without saving the latest changes?")
            )
              e.preventDefault();
          }}
        >
          <ArrowLeft size={16} />
          <span>Dashboard</span>
        </Link>

        <input
          aria-label="Presentation title"
          title={title}
          maxLength={120}
          defaultValue={title}
          disabled={renaming}
          onBlur={(e) => void rename(e.currentTarget)}
          onKeyDown={(e) => {
            if (e.key === "Escape") e.currentTarget.value = title;
            if (e.key === "Escape" || e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <span className={s.tag}>Draft</span>
        <span
          className={s.saved}
          role="status"
          title={"Revision " + deck.revision}
        >
          {status === "Saved" && !renaming && <CloudCheck size={16} />}
          {renaming ? "Renaming..." : status}
        </span>
        <button
          className={s.present}
          aria-label="Present"
          title="Present"
          onClick={() => preview.current?.showModal()}
        >
          <Play size={15} />
          <span>Present</span>
        </button>
        <Downloads deck={deck} title={title} />
      </header>
      {(state ||
        renameError ||
        status === "Save failed" ||
        status === "Revision conflict") && (
        <div className={s.alert} role="alert">
          {renameError && "Rename failed. Try again."}
          {state}
          {status === "Save failed" && (
            <button onClick={retry}>Retry save</button>
          )}
          {status === "Revision conflict" &&
            "Another session saved changes. Download your copy before reloading."}
          {!saving && (state || renameError) && (
            <button
              aria-label="Dismiss"
              onClick={() => {
                setState("");
                setRenameError(false);
              }}
            >
              <X size={16} />
            </button>
          )}
        </div>
      )}
      <div
        className={s.toolbar}
        role="toolbar"
        aria-label="Presentation controls"
      >
        <button
          title="Toggle slides"
          aria-pressed={left}
          onClick={() => setLeft(!left)}
        >
          <PanelLeft size={17} />
        </button>
        <i />
        <button
          title="Undo (Ctrl/⌘ Z)"
          aria-label="Undo"
          disabled={!canUndo}
          onClick={() => undo(false)}
        >
          <Undo2 size={17} />
        </button>
        <button
          title="Redo (Ctrl/⌘ Shift Z)"
          aria-label="Redo"
          disabled={!canRedo}
          onClick={() => undo(true)}
        >
          <Redo2 size={17} />
        </button>
        <i />
        <button
          title="Clear selection (Escape)"
          aria-pressed={!selected}
          onClick={() => select("")}
        >
          <MousePointer2 size={17} />
        </button>
        <button
          title="Add text"
          aria-label="+ Text"
          onClick={() =>
            insert({
              ...base(),
              type: "text",
              width: 480,
              height: 100,
              content: "New text",
              style: {
                font: deck.font,
                size: 40,
                color:
                  slide.background.toLowerCase() < "#888888"
                    ? "#ffffff"
                    : "#181828",
              },
            })
          }
        >
          <Type size={17} /> Text
        </button>
        <button
          title="Add image"
          disabled={saving}
          aria-label="+ Image"
          onClick={() => {
            setReplacing(false);
            file.current?.click();
          }}
        >
          <ImagePlus size={17} /> Image
        </button>
        <input
          ref={file}
          hidden
          type="file"
          aria-label="Upload image"
          accept="image/png,image/jpeg,image/webp"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void image(f, replacing);
            e.target.value = "";
          }}
        />

        <i />
        {(
          [
            ["weight", Bold],
            ["italic", Italic],
          ] as const
        ).map(([key, Icon]) => {
          const active =
            key === "weight"
              ? (selected?.style.weight ?? 400) >= 600
              : !!selected?.style.italic;
          return (
            <button
              key={key}
              title={key === "weight" ? "Toggle bold" : "Toggle italic"}
              disabled={selected?.type !== "text"}
              aria-pressed={active}
              onClick={() =>
                selected &&
                update({
                  ...selected,
                  style: {
                    ...selected.style,
                    [key]: key === "weight" ? (active ? 400 : 700) : !active,
                  },
                })
              }
            >
              <Icon size={16} />
            </button>
          );
        })}

        <i />
        {(
          [
            ["left", AlignLeft],
            ["center", AlignCenter],
            ["right", AlignRight],
          ] as const
        ).map(([align, Icon]) => (
          <button
            key={align}
            title={"Align " + align}
            disabled={selected?.type !== "text"}
            aria-pressed={
              selected?.type === "text" &&
              (selected.style.align ?? "left") === align
            }
            onClick={() => {
              if (selected?.type === "text")
                update({ ...selected, style: { ...selected.style, align } });
            }}
          >
            <Icon size={16} />
          </button>
        ))}
        <button
          title="Delete selection (Delete)"
          disabled={!selected}
          onClick={remove}
        >
          <Trash2 size={16} />
        </button>
        <button
          style={{ marginLeft: "auto" }}
          title="Toggle properties"
          aria-pressed={right}
          onClick={() => setRight(!right)}
        >
          <PanelRight size={17} />
        </button>
      </div>
      <div className={s.layout}>
        <nav
          hidden={!left}
          aria-label="Slide thumbnails"
          className={s.rail}
          ref={rail}
        >
          <div className={s.railTitle}>
            Slides{" "}
            <button
              title="Add slide"
              disabled={saving || deck.slides.length >= 60}
              onClick={() => edit("after")}
            >
              <Plus size={16} />
            </button>
          </div>
          {deck.slides.map((item, i) => (
            <div
              className={s.row}
              key={item.id}
              onContextMenu={(e) => {
                e.preventDefault();
                show(i);
                menu.current?.showModal();
              }}
            >
              <button
                data-thumb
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
                    deckId={deck.id}
                    slide={item}
                    width={deck.width}
                    height={deck.height}
                  />
                </div>
              </button>
              <button
                aria-label={"Slide " + (i + 1) + " actions"}
                onClick={() => {
                  show(i);
                  menu.current?.showModal();
                }}
              >
                <Ellipsis size={15} />
              </button>
            </div>
          ))}
        </nav>

        <div className={s.stage}>
          <div
            className={s.canvas}
            onClick={(e) => {
              if (e.target === e.currentTarget) select("");
            }}
          >
            <div
              style={{
                width:
                  "min(" +
                  zoom +
                  "cqw, " +
                  (zoom * deck.width) / deck.height +
                  "cqh)",
              }}
            >
              <Canvas
                key={slide.id}
                slide={slide}
                deck={deck}
                selected={selected}
                select={(id) => {
                  select(id);
                  if (id) setRight(true);
                }}
                update={update}
                focus={() => {
                  input.current?.focus();
                  input.current?.select();
                }}
              />
            </div>
          </div>
          {panel === "notes" && (
            <div className={s.drawer}>
              <h2>Speaker notes</h2>
              <textarea
                aria-label="Speaker notes"
                maxLength={1200}
                placeholder="Add speaker notes"
                value={slide.notes}
                onChange={(e) =>
                  change(
                    deck.slides.map((t) =>
                      t === slide ? { ...slide, notes: e.target.value } : t,
                    ),
                    "notes:" + slide.id,
                  )
                }
              />
            </div>
          )}
          {panel === "evidence" && (
            <div className={s.drawer}>
              <section>
                <h2>
                  <FileCode2 size={17} />
                  Original repository evidence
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
                            {e.id.startsWith("edge")
                              ? " (module)"
                              : ":" + e.line}
                          </code>
                        </li>
                      ))}
                    </ul>
                  </details>
                )}
              </section>
            </div>
          )}
        </div>
        <aside hidden={!right} className={s.inspector}>
          {selected ? (
            <Properties
              deck={deck}
              item={selected}
              update={update}
              input={input}
              remove={remove}
              replace={() => {
                setReplacing(true);
                file.current?.click();
              }}
            />
          ) : (
            <section>
              <h2>Slide properties</h2>
              <dl>
                <dt>Layout</dt>
                <dd>{slide.layout}</dd>
                <dt>Design</dt>
                <dd>{deck.template}</dd>
                <dt>Aspect ratio</dt>
                <dd>{deck.aspect}</dd>
                <dt>Background</dt>
                <dd>
                  <input
                    type="color"
                    aria-label="Slide background"
                    value={slide.background}
                    onChange={(e) =>
                      change(
                        deck.slides.map((t) =>
                          t === slide
                            ? { ...slide, background: e.target.value }
                            : t,
                        ),
                        "bg:" + slide.id,
                      )
                    }
                  />
                </dd>
              </dl>
            </section>
          )}
          <section>
            <details open>
              <summary>Layers · {slide.elements.length}</summary>
              {[...slide.elements]
                .sort((a, b) => b.z - a.z)
                .map((item, i) => (
                  <button
                    className={s.layer}
                    key={item.id}
                    aria-pressed={selected === item}
                    onClick={() => select(item.id)}
                  >
                    <span>{item.type}</span>
                    {item.content || "Layer " + (slide.elements.length - i)}
                  </button>
                ))}
            </details>
          </section>
          <section>
            <h2>{repository}</h2>
            <p>
              {deck.mode === "ai" ? "AI-assisted" : "Deterministic"} · Revision{" "}
              {deck.revision}
            </p>
            <p>
              Double-click text to edit. Drag to move or resize. Hold Alt to
              skip center snapping.
            </p>
          </section>
        </aside>
      </div>
      <div className={s.phone}>
        Use a larger screen to edit this presentation.
      </div>
      <div className={s.pager}>
        <button
          title="Speaker notes"
          aria-pressed={panel === "notes"}
          onClick={() => setPanel(panel === "notes" ? "" : "notes")}
        >
          <NotebookPen size={16} /> Notes
        </button>
        <button
          title="Repository evidence"
          aria-pressed={panel === "evidence"}
          onClick={() => setPanel(panel === "evidence" ? "" : "evidence")}
        >
          <FileCode2 size={16} /> Evidence
        </button>
        <div style={{ flex: 1 }} />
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

        <div style={{ flex: 1 }} />
        <button
          title="Zoom out"
          disabled={zoom <= 25}
          onClick={() => setZoom(zoom - 25)}
        >
          <Minus size={16} />
        </button>
        <button title="Reset zoom" onClick={() => setZoom(100)}>
          {zoom}%
        </button>
        <button
          title="Zoom in"
          disabled={zoom >= 300}
          onClick={() => setZoom(zoom + 25)}
        >
          <Plus size={16} />
        </button>
        <button title="Fit to screen" onClick={() => setZoom(100)}>
          <Maximize size={15} />
          Fit
        </button>
      </div>
      <dialog
        className={s.menu}
        ref={menu}
        aria-label="Slide actions"
        onClick={(e) => {
          if (e.currentTarget === e.target) menu.current?.close();
        }}
      >
        <h2>
          Slide {index + 1}
          <button
            aria-label="Close actions"
            onClick={() => menu.current?.close()}
          >
            <X size={16} />
          </button>
        </h2>
        {(
          ["before", "after", "duplicate", "delete", "up", "down"] as const
        ).map((action, i) => (
          <button
            key={action}
            type="button"

            disabled={
              saving ||
              (i < 3 && deck.slides.length >= 60) ||
              (i === 3 && deck.slides.length === 1) ||
              (i === 4 && !index) ||
              (i === 5 && index === deck.slides.length - 1)
            }
            onClick={() => {
              menu.current?.close();
              if (action === "delete" && !confirm("Delete this slide?")) return;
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
      </dialog>
      <dialog
        aria-label="Presentation mode"
        className={s.preview}
        ref={preview}
      >
        <div>
          <SlideView
            deckId={deck.id}
            slide={slide}
            width={deck.width}
            height={deck.height}
          />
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
          <button
            title="Exit presentation (Escape)"
            onClick={() => preview.current?.close()}
          >
            <X size={17} />
            Exit
          </button>
        </div>
      </dialog>
    </section>
  );
}
