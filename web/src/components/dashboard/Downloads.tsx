import { ChevronDown, Download, FileText, Presentation } from "lucide-react";
import s from "./viewer.module.css";
import { useState } from "react";
import type { Deck } from "@/modules/presentation-documents/schema";
import { prepare } from "@/modules/export/layout";
export function Downloads({ deck, title }: { deck: Deck; title: string }) {
  const [busy, setBusy] = useState(""),
    [failed, setFailed] = useState(false);
  async function download(type: "pdf" | "pptx") {
    setBusy(type);
    setFailed(false);
    try {
      const data = await prepare(deck);
      const blob =
        type === "pdf"
          ? await (await import("@/modules/export/pdf")).pdf(data)
          : await (await import("@/modules/export/pptx")).pptx(data);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download =
        (title
          .replace(/[<>:"/\\|?*]/g, "-")
          .trim()
          .slice(0, 100) || "Presentation") +
        "." +
        type;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      setFailed(true);
    } finally {
      setBusy("");
    }
  }
  return (
    <details
      className={s.export}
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
      <summary>
        <Download size={16} />
        {busy ? "Preparing..." : "Export"}
        <ChevronDown size={14} />
      </summary>
      <div>
        {(["pdf", "pptx"] as const).map((type) => (
          <button
            key={type}
            aria-label={"Download " + type.toUpperCase()}
            disabled={!!busy}
            onClick={(e) => {
              e.currentTarget.closest("details")?.querySelector("summary")?.focus();
              void download(type);
            }}
          >
            {type === "pdf" ? (
              <FileText size={16} />
            ) : (
              <Presentation size={16} />
            )}
            <span>
              {busy === type ? "Preparing…" : "Download " + type.toUpperCase()}
              <small>
                {type === "pdf" ? "PDF document" : "Editable PowerPoint"}
              </small>
            </span>
          </button>
        ))}
        {failed && (
          <span role="alert">
            Export failed. Check image access and file size, then retry.
          </span>
        )}
      </div>
    </details>
  );
}
