"use client";
import { useState } from "react";
import { Copy, Check } from "lucide-react";
import d from "./library.module.css";
export function Command({ command }: { command: string }) {
  const [state, setState] = useState("Copy");
  async function copy() {
    try {
      await navigator.clipboard.writeText(command);
      setState("Copied");
    } catch {
      setState("Select and copy manually");
    }
  }
  return (
    <div className={d.command}>
      <pre>
        <code>{command}</code>
      </pre>
      <button type="button" onClick={copy} aria-label={"Copy " + command}>
        <span aria-live="polite">{state}</span>
        {state === "Copied" ? <Check size={15} /> : <Copy size={15} />}
      </button>
    </div>
  );
}
