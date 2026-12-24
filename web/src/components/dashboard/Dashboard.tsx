"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  ArrowRight,
  LayoutGrid,
  List,
  Ellipsis,
  Terminal,
  GitBranch,
  Presentation as Slides,
  Search,
  Plus,
  Pencil,
  Trash2,
  FolderGit2,
} from "lucide-react";
import { SlideView } from "./SlideView";
import type { Slide } from "@/modules/presentation-documents/schema";
import type { Presentation } from "@/modules/projects/schema";
import { Command } from "./Command";
import s from "./workspace.module.css";
import d from "./library.module.css";

const filters = {
  all: "All presentations",
  draft: "Drafts",
  completed: "Completed",
} as const;
type View = keyof typeof filters;
type Action = { type: "rename" | "delete"; item: Presentation };
export function Dashboard({
  name,
  overview = true,
  credits,
  presentations,
  initialView = "all",
}: {
  name: string;
  overview?: boolean;
  credits: number | null;
  presentations: (Presentation & { cover?: Slide })[] | null;
  initialView?: View;
}) {
  const [grid, setGrid] = useState(true);
  const [message, notify] = useState("");
  const recent = overview
    ? presentations
        ?.filter((p) => p.status === "draft" && p.cover)
        .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))
        .slice(0, 3)
    : [];
  const first = name.trim().split(/\s+/)[0];
  const [view, setView] = useState<View>(initialView);
  const [search, setSearch] = useState("");
  const [order, setOrder] = useState("recent");
  const [action, setAction] = useState<Action | null>(null);
  const [title, setTitle] = useState("");
  const [error, setError] = useState(false);
  const [pending, startTransition] = useTransition();
  const dialog = useRef<HTMLDialogElement>(null);
  const router = useRouter();
  const query = search.trim().toLowerCase();
  const rows = presentations
    ?.filter(
      (p) =>
        (view === "all" || p.status === view) &&
        [p.title, p.repository].some((v) => v.toLowerCase().includes(query)),
    )
    .sort((a, b) =>
      order === "name"
        ? a.title.localeCompare(b.title)
        : (Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) *
          (order === "recent" ? 1 : -1),
    );
  function open(type: Action["type"], item: Presentation) {
    setAction({ type, item });
    setError(false);
    setTitle(item.title);
    dialog.current?.showModal();
    requestAnimationFrame(() =>
      dialog.current?.querySelector("input")?.select(),
    );
  }
  function submit() {
    if (!action || pending) return;
    startTransition(async () => {
      try {
        const res = await fetch("/api/v1/presentations", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-repodeck-request": "session",
          },
          body: JSON.stringify({
            action: action.type,
            id: action.item.id,
            title: action.type === "rename" ? title.trim() : undefined,
          }),
        });
        if (!res.ok) throw new Error();
        notify(
          action.type === "rename"
            ? "Presentation renamed"
            : "Presentation deleted",
        );
        dialog.current?.close();
        router.refresh();
      } catch {
        setError(true);
      }
    });
  }
  return (
    <>
      <div className={s.intro}>
        <div>
          <h1>
            {overview
              ? "Welcome" + (first ? ", " + first : "") + "."
              : initialView === "draft"
                ? "Drafts"
                : "Presentations"}
          </h1>
          <p className={d.subtitle}>
            Manage your presentations and pick up where you left off.
          </p>
        </div>
        <Link className={s.primary} href="/new">
          <Plus size={18} />
          New presentation
        </Link>
      </div>
      {message && (
        <button className={s.notice} onClick={() => notify("")}>
          <span role="status">{message}</span> &times;
        </button>
      )}
      {!!recent?.length && (
        <section className={d.recent}>
          <h2>Continue editing</h2>
          <div className={d.grid}>
            {recent.map((p) => (
              <Link
                key={p.id}
                href={"/playground/" + p.projectId}
                className={d.resume}
              >
                <Cover item={p} />
                <strong>{p.title}</strong>
                <Info item={p} />
                <span>
                  Resume draft <ArrowRight size={14} />
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}
      {!!presentations?.length && <h2>Presentation library</h2>}
      {credits === 0 && (
        <p className={s.notice}>
          You have no credits left. Upgrade required for new decks. You can
          still view existing drafts and save settings.
        </p>
      )}
      <section aria-label="Presentations" aria-busy={pending}>
        {!!presentations?.length && (
          <div className={d.toolbar}>
            <div className={d.tabs}>
              {(Object.keys(filters) as View[]).map((v) => (
                <button
                  key={v}
                  aria-pressed={view === v}
                  onClick={() => setView(v)}
                >
                  {filters[v]}
                </button>
              ))}
            </div>
            <label>
              <Search size={16} />
              <input
                type="search"
                placeholder="Search title or repository"
                aria-label="Search title or repository"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </label>
            <select
              aria-label="Sort by last edited"
              value={order}
              onChange={(e) => setOrder(e.target.value)}
            >
              <option value="recent">Most recent</option>
              <option value="oldest">Oldest first</option>
              <option value="name">Name A-Z</option>
            </select>
            <div className={d.switcher}>
              <button
                title="Grid view"
                aria-pressed={grid}
                onClick={() => setGrid(true)}
              >
                <LayoutGrid size={16} />
              </button>
              <button
                title="List view"
                aria-pressed={!grid}
                onClick={() => setGrid(false)}
              >
                <List size={16} />
              </button>
            </div>
          </div>
        )}
        {!rows ? (
          <p className={s.notice} role="alert">
            Presentations unavailable.{" "}
            <button onClick={() => router.refresh()}>Try again</button>
          </p>
        ) : !presentations?.length ? (
          <div className={d.empty}>
            <div className={d.branch}>
              <FolderGit2 />
              <GitBranch />
              <Slides />
            </div>
            <h2>No presentations yet</h2>
            <p>
              Run this command in your repository to connect your first project.
            </p>
            <Command command="repodeck init" />
            <Link className={s.textLink} href="/new">
              CLI setup instructions <ArrowRight size={16} />
            </Link>
          </div>
        ) : !rows.length ? (
          <div className={d.empty} role="status">
            <h2>No matching presentations</h2>
            <button
              className={s.textLink}
              onClick={() => {
                setView("all");
                setSearch("");
              }}
            >
              Show all presentations
            </button>
          </div>
        ) : (
          <div className={grid ? d.grid : d.list}>
            {rows.map((p) => (
              <article key={p.id} className={d.row}>
                <Link className={d.open} href={"/playground/" + p.projectId}>
                  <Cover item={p} />
                  <div>
                    <strong>{p.title}</strong>
                    <p>{p.repository}</p>
                  </div>
                  <Info item={p} />
                </Link>
                <details
                  onBlur={(e) => {
                    if (!e.currentTarget.contains(e.relatedTarget))
                      e.currentTarget.open = false;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      e.currentTarget.open = false;
                      e.currentTarget.querySelector("summary")?.focus();
                    }
                  }}
                >
                  <summary aria-label={"Actions for " + p.title}>
                    <Ellipsis size={18} />
                  </summary>
                  <div>
                    <Link href={"/playground/" + p.projectId}>
                      <Slides size={15} />
                      {p.status === "draft" ? "Resume draft" : "Open"}
                    </Link>
                    {(["rename", "delete"] as const).map((type) => (
                      <button
                        key={type}
                        disabled={pending}
                        onClick={(e) => {
                          const menu = e.currentTarget.closest("details");
                          if (menu) {
                            menu.open = false;
                            menu.querySelector("summary")?.focus();
                          }
                          open(type, p);
                        }}
                      >
                        {type === "rename" ? (
                          <>
                            <Pencil size={15} />
                            Rename
                          </>
                        ) : (
                          <>
                            <Trash2 size={15} />
                            Delete
                          </>
                        )}
                      </button>
                    ))}
                  </div>
                </details>
              </article>
            ))}
          </div>
        )}
      </section>
      {!!presentations?.length && (
        <aside className={d.connect}>
          <Terminal size={19} />
          <div>
            <strong>Connect a repository</strong>
            <p>Run in your project folder.</p>
          </div>
          <Command command="repodeck init" />
          <Link href="/new">
            CLI setup instructions <ArrowRight size={15} />
          </Link>
        </aside>
      )}
      <dialog
        ref={dialog}
        className={d.dialog}
        aria-labelledby="dialog-title"
        onCancel={(e) => {
          if (pending) e.preventDefault();
        }}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <h2 id="dialog-title">
            {action?.type === "rename"
              ? "Rename presentation"
              : "Delete presentation?"}
          </h2>
          {action?.type === "rename" ? (
            <input
              required
              maxLength={120}
              value={title}
              aria-label="Presentation title"
              onChange={(e) => setTitle(e.target.value)}
            />
          ) : (
            <p>
              Delete “{action?.item.title}”? The repository project stays
              connected. This cannot be undone. Deleting a draft does not refund
              a credit.
            </p>
          )}
          {error && (
            <p role="alert">
              Couldn’t update the presentation. Please try again.
            </p>
          )}
          <footer>
            <button
              type="button"
              disabled={pending}
              onClick={() => dialog.current?.close()}
            >
              Cancel
            </button>
            <button
              className={s.primary}
              disabled={pending || (action?.type === "rename" && !title.trim())}
            >
              {pending
                ? "Updating…"
                : action?.type === "rename"
                  ? "Save"
                  : "Delete"}
            </button>
          </footer>
        </form>
      </dialog>
    </>
  );
}

function Cover({ item: p }: { item: Presentation & { cover?: Slide } }) {
  return (
    <span className={d.cover} aria-hidden>
      <span style={{ width: p.config?.aspect === "4:3" ? "75%" : "100%" }}>
        {p.cover ? (
          <SlideView
            deckId={p.id}
            slide={p.cover}
            width={p.config?.aspect === "4:3" ? 1200 : 1600}
            height={900}
          />
        ) : (
          <Slides size={30} />
        )}
      </span>
    </span>
  );
}
function Info({ item: p }: { item: Presentation }) {
  return (
    <div className={d.info}>
      <span className={s.badge}>
        {p.status === "draft"
          ? "Draft"
          : p.status === "completed"
            ? "Completed"
            : "Configuration"}
      </span>
      {p.slideCount !== null && <span>{p.slideCount} slides</span>}
      <time dateTime={p.updatedAt} title={p.updatedAt}>
        Edited{" "}
        {new Date(p.updatedAt).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          year: "numeric",
          timeZone: "UTC",
        })}
      </time>
    </div>
  );
}
