"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, useTransition } from "react";
import {
  ArrowRight,
  GitBranch,
  Presentation as Slides,
  Search,
  Plus,
  Pencil,
  Trash2,
  FolderGit2,
} from "lucide-react";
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
  credits,
  presentations,
  initialView = "all",
}: {
  name: string;
  credits: number | null;
  presentations: Presentation[] | null;
  initialView?: View;
}) {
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
    .sort(
      (a, b) =>
        (Date.parse(b.updatedAt) - Date.parse(a.updatedAt)) *
        (order === "recent" ? 1 : -1),
    );
  const metrics = {
    "Total presentations": presentations?.length,
    Drafts: presentations?.filter((p) => p.status === "draft").length,
    Completed: presentations?.filter((p) => p.status === "completed").length,
    "Free credits": credits,
    "Purchased credits": credits === null ? null : 0,
  };
  function open(type: Action["type"], item: Presentation) {
    setAction({ type, item });
    setError(false);
    setTitle(item.title);
    dialog.current?.showModal();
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
          <p className={s.kicker}>Personal workspace</p>
          <h1>Welcome{first ? ", " + first : ""}.</h1>
        </div>
        <Link className={s.primary} href="/new">
          <Plus size={18} />
          New presentation
        </Link>
      </div>
      <dl className={d.metrics}>
        {Object.entries(metrics).map(([key, value]) => (
          <div key={key}>
            <dt>{key}</dt>
            <dd>{value ?? "—"}</dd>
          </div>
        ))}
      </dl>
      {credits === 0 && (
        <p className={s.notice}>
          You have no credits left. Upgrade required for new decks. You can
          still view existing drafts and save settings.
        </p>
      )}
      <section aria-label="Presentations" aria-busy={pending}>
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
          </select>
        </div>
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
          rows.map((p) => (
            <article key={p.id} className={d.row}>
              <Slides size={27} />
              <div>
                <h2>{p.title}</h2>
                <p>
                  {p.repository}
                  {p.slideCount !== null && " · " + p.slideCount + " slides"}
                </p>
              </div>
              <div>
                <span className={s.badge}>
                  {p.status === "configuration"
                    ? "Configuration"
                    : p.status === "draft"
                      ? "Draft"
                      : "Completed"}
                </span>
                <p>
                  Edited{" "}
                  <time dateTime={p.updatedAt}>
                    {new Date(p.updatedAt)
                      .toISOString()
                      .slice(0, 16)
                      .replace("T", " ")}{" "}
                    UTC
                  </time>
                </p>
              </div>
              <Link className={s.textLink} href={"/playground/" + p.projectId}>
                {p.status === "draft" ? "Resume draft" : "Open"}{" "}
                <ArrowRight size={15} />
              </Link>
              <button
                disabled={pending}
                aria-label={"Rename " + p.title}
                onClick={() => open("rename", p)}
              >
                <Pencil size={16} />
              </button>
              <button
                disabled={pending}
                aria-label={"Delete " + p.title}
                onClick={() => open("delete", p)}
              >
                <Trash2 size={16} />
              </button>
            </article>
          ))
        )}
      </section>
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
