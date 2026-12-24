import { useState, useEffect, useRef } from "react";
import type { Deck, Slide } from "@/modules/presentation-documents/schema";
export const headers = {
  "Content-Type": "application/json",
  "x-repodeck-request": "session",
};
export function useDraft(initial: Deck) {
  const [slides, setSlides] = useState(initial.slides),
    [revision, setRevision] = useState(initial.revision);
  const [status, setStatus] = useState("Saved"),
    [retry, setRetry] = useState(0);
  const [buttons, setButtons] = useState({ canUndo: false, canRedo: false });
  const immediate = useRef(false);
  const saved = useRef(initial.slides),
    busy = useRef(false),
    latest = useRef(slides);
  const history = useRef<{
    past: Slide[][];
    future: Slide[][];
    group: string;
    time: number;
  }>({ past: [], future: [], group: "", time: 0 });
  function change(next: Slide[], group = "", travel = false) {
    const h = history.current;
    if (!travel) {
      if (!group || group !== h.group || Date.now() - h.time > 750)
        h.past = [...h.past.slice(-29), latest.current];
      h.future = [];
    }
    h.group = group;
    h.time = Date.now();
    setButtons({ canUndo: h.past.length > 0, canRedo: h.future.length > 0 });
    latest.current = next;
    setSlides(next);
    if (!busy.current && status !== "Revision conflict")
      setStatus(next === saved.current ? "Saved" : "Unsaved changes");
  }
  function travel(redo: boolean) {
    const h = history.current,
      next = (redo ? h.future : h.past).pop();
    if (!next) return;
    (redo ? h.past : h.future).push(latest.current);
    change(next, "", true);
  }
  useEffect(() => {
    const warn = (e: BeforeUnloadEvent) => {
      if (busy.current || saved.current !== latest.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, []);
  useEffect(() => {
    if (status !== "Unsaved changes") return;
    const timer = setTimeout(
      async () => {
        if (busy.current || slides !== latest.current) return;
        busy.current = true;
        setStatus("Saving");
        try {
          const response = await fetch("/api/v1/draft", {
            method: "POST",
            headers,
            body: JSON.stringify({ id: initial.id, revision, slides }),
            signal: AbortSignal.timeout(15000),
          });
          if (response.status === 409) {
            setStatus("Revision conflict");
            return;
          }
          if (!response.ok || !(await response.json()).ok) throw Error();
          saved.current = slides;
          setRevision(revision + 1);
          setStatus(slides === latest.current ? "Saved" : "Unsaved changes");
        } catch {
          setStatus("Save failed");
        } finally {
          busy.current = false;
        }
        immediate.current = false;
      },
      immediate.current ? 0 : 950,
    );
    return () => clearTimeout(timer);
  }, [slides, status, initial.id, revision, retry]);
  return {
    deck: { ...initial, slides, revision },
    change,
    travel,
    status,
    retry: () => {
      if (status !== "Unsaved changes" && status !== "Save failed") return;
      immediate.current = true;
      setRetry((n) => n + 1);
      setStatus("Unsaved changes");
    },
    ...buttons,
  };
}
