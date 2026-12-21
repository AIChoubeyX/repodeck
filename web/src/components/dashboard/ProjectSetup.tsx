"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  GitBranch,
  LockKeyhole,
  SlidersHorizontal,
  FileCode2,
  ChevronDown,
} from "lucide-react";
import {
  aspects,
  counts,
  fonts,
  purposes,
  templates,
  type Project,
  type Presentation,
} from "@/modules/projects/schema";
import s from "./project.module.css";

function Choice({
  name,
  label,
  options,
  value,
}: {
  name: string;
  label: string;
  options: readonly (number | string)[];
  value: string | number;
}) {
  return (
    <label>
      {label}
      <span className={s.select}>
        <select name={name} defaultValue={value}>
          {options.map((option) => (
            <option key={option}>{option}</option>
          ))}
        </select>
        <ChevronDown aria-hidden size={16} />
      </span>
    </label>
  );
}

export function ProjectSetup({
  project,
  presentation,
  credits,
  aiAvailable,
}: {
  project: Project;
  presentation: Presentation;
  credits: number | null;
  aiAvailable: boolean;
}) {
  const config = presentation.config;
  const router = useRouter();
  const { metrics, coverage, findings } = project;
  const [status, setStatus] = useState<
    "idle" | "saving" | "saved" | "generating" | "generated" | "error"
  >("idle");
  const [message, setMessage] = useState("");
  const [reviewed, setReviewed] = useState(false);
  const [approved, setApproved] = useState(false);
  const [mode, setMode] = useState<"deterministic" | "ai">("deterministic");
  const busy =
    status === "saving" || status === "generating" || status === "generated";
  const eligible = credits !== null && credits > 0;
  function row(f: Project["findings"][number], i: number) {
    return (
      <li key={i}>
        <span>{String(i + 1).padStart(2, "0")}</span>
        <div>
          {metrics?.groups[i] && <span>{metrics.groups[i]} · </span>}
          {f.title}
          <code>
            {f.path}:{f.line}
          </code>
        </div>
      </li>
    );
  }
  async function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const generate =
      (e.nativeEvent as SubmitEvent).submitter?.id === "generate";
    if (generate && (!eligible || !approved || !reviewed)) return;
    const fields = Object.fromEntries(new FormData(e.currentTarget));
    const payload = {
      id: presentation.id,
      config: { ...fields, count: Number(fields.count) },
    };
    setStatus(generate ? "generating" : "saving");
    setMessage(
      generate
        ? "Generating your deck… We’ll plan the content, compose the slides and check them before saving."
        : "Saving settings…",
    );
    try {
      const response = await fetch(
        generate ? "/api/v1/generate" : "/api/v1/presentations",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "x-repodeck-request": "session",
          },
          body: JSON.stringify(
            generate
              ? {
                  ...payload,
                  reviewed,
                  consent: approved,
                  mode,
                  requestId: crypto.randomUUID(),
                }
              : { ...payload, action: "save" },
          ),
        },
      );
      if (generate) {
        const body = await response.json();
        if (!response.ok || !body.ok) {
          setStatus("error");
          setApproved(false);
          setMessage(
            (body.error || "Generation failed.") +
              " Review your options and confirm to try again.",
          );
          return;
        }
        setStatus("generated");
        setMessage("Draft saved. Opening your presentation…");
        router.refresh();
      } else {
        if (!response.ok) throw new Error();
        setStatus("saved");
        setMessage("Configuration saved.");
      }
    } catch {
      setStatus("error");
      setApproved(false);
      setMessage(
        generate
          ? "Couldn’t confirm generation. Refresh to check for a saved draft before retrying."
          : "Couldn’t save. Check your settings and try again.",
      );
    }
  }
  return (
    <div className={s.project}>
      <div className={s.label}>
        <GitBranch size={16} aria-hidden />
        Playground
      </div>
      <h1>{project.name}</h1>
      <div className={s.columns}>
        <div className={s.overview}>
          <section className={s.panel}>
            <h2>
              <GitBranch aria-hidden size={19} />
              Repository analysis
            </h2>
            <dl>
              {[
                ["Languages", project.languages.join(", ") || "None detected"],
                [
                  "Detected or declared frameworks",
                  project.frameworks.join(", ") || "None detected",
                ],
                [
                  "Coverage",
                  coverage.selected +
                    " of " +
                    coverage.total +
                    (metrics ? " files selected" : " files analyzed"),
                ],
                ...(metrics
                  ? [
                      ["Analyzed", metrics.analyzed + " files"],
                      ["Represented modules", String(metrics.modules.length)],
                    ]
                  : []),
                ["Analysis mode", "Deterministic • Local CLI"],
                ["Review status", "Transfer approved in CLI"],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </div>
              ))}
            </dl>
            <p>Findings reflect only the evidence transferred from your CLI.</p>
            {metrics?.warnings.map((warning, i) => (
              <p className={s.warning} key={i}>
                {warning}
              </p>
            ))}
            <details className={s.inspect}>
              <summary>
                Inspect scan details <ChevronDown size={14} />
              </summary>
              <dl>
                {Object.entries({
                  "Discovered files": coverage.total,
                  "Eligible files": metrics?.eligible,
                  "Excluded files": metrics?.excluded,
                  "Selected files": metrics?.selected,
                  "Analyzed files": metrics?.analyzed ?? coverage.selected,
                  "Partially analyzed": metrics?.partial,
                  "Files outside selection": metrics
                    ? coverage.total - metrics.selected
                    : undefined,
                  "Transferred findings": findings.length,
                  "Unique evidence references": new Set(
                    findings.map((f) => f.path + ":" + f.line),
                  ).size,
                }).map(([key, value]) => (
                  <div key={key}>
                    <dt>{key}</dt>
                    <dd>{value ?? "Not reported"}</dd>
                  </div>
                ))}
              </dl>
              {metrics ? (
                <>
                  <p>Represented modules</p>
                  <code>{metrics.modules.join(", ") || "None reported"}</code>
                  <p>Import relationships</p>
                  {metrics.imports.length ? (
                    metrics.imports.map((edge, i) => (
                      <code key={i}>{edge}</code>
                    ))
                  ) : (
                    <code>None reported</code>
                  )}
                </>
              ) : (
                <p>
                  Reconnect with the latest CLI to include detailed selection
                  metrics.
                </p>
              )}
            </details>
          </section>
          <section className={s.panel}>
            <h2>
              <FileCode2 size={19} aria-hidden />
              Ranked findings
            </h2>
            {findings.length ? (
              <>
                <ol>{findings.slice(0, 5).map(row)}</ol>
                {findings.length > 5 && (
                  <details className={s.inspect}>
                    <summary>
                      Show {findings.length - 5} more findings{" "}
                      <ChevronDown size={14} />
                    </summary>
                    <ol>{findings.slice(5).map((f, i) => row(f, i + 5))}</ol>
                  </details>
                )}
              </>
            ) : (
              <p>No findings were included in this scan.</p>
            )}
          </section>
        </div>
        <form
          className={s.panel}
          onSubmit={save}
          onChange={() => {
            setStatus("idle");
            setMessage("");
          }}
        >
          <h2>
            <SlidersHorizontal size={19} aria-hidden />
            Presentation settings
          </h2>
          <fieldset disabled={busy} onChange={() => setApproved(false)}>
            <label>
              Presentation title
              <input
                name="title"
                required
                pattern=".*\S.*"
                maxLength={120}
                defaultValue={config?.title ?? presentation.title}
              />
            </label>
            <label>
              Subtitle
              <input
                name="subtitle"
                maxLength={240}
                placeholder="Optional"
                defaultValue={config?.subtitle ?? ""}
              />
            </label>
            <div className={s.pair}>
              <Choice
                name="count"
                label="Number of slides"
                value={config?.count ?? 8}
                options={counts}
              />
              <Choice
                name="aspect"
                label="Aspect ratio"
                value={config?.aspect ?? "16:9"}
                options={aspects}
              />
            </div>
            <Choice
              name="purpose"
              label="Presentation purpose"
              value={config?.purpose ?? purposes[0]}
              options={purposes}
            />
            <Choice
              name="font"
              label="Font"
              value={config?.font ?? fonts[0]}
              options={fonts}
            />
            <Choice
              name="template"
              label="Design template"
              value={config?.template ?? templates[0]}
              options={templates}
            />
            <details>
              <summary>
                <LockKeyhole size={14} aria-hidden />
                Premium designs <ChevronDown aria-hidden size={14} />
              </summary>
              <p>
                Planned designs include Bento Studio, Editorial Pro, Blueprint,
                Pitch Deck Pro and Research Modern.
              </p>
            </details>
            <button className="rd-btn rd-secondary" type="submit">
              {status === "saving" ? "Saving…" : "Save configuration"}
            </button>

            <p>Saving settings uses no credits.</p>
          </fieldset>
          <fieldset className={s.generate} disabled={busy}>
            <h2>Generate presentation</h2>
            {!eligible ? (
              <p className={s.warning}>
                {credits === 0
                  ? "Upgrade required. You have no credits left. Your saved drafts remain accessible."
                  : "Credit balance unavailable. Refresh before generating."}
              </p>
            ) : (
              <>
                <label>
                  Generation mode
                  <span className={s.select}>
                    <select
                      value={mode}
                      onChange={(e) => {
                        setMode(
                          e.target.value === "ai" ? "ai" : "deterministic",
                        );
                        setApproved(false);
                      }}
                    >
                      <option value="deterministic">Deterministic</option>
                      <option value="ai" disabled={!aiAvailable}>
                        AI-assisted · Groq{!aiAvailable && " (unavailable)"}
                      </option>
                    </select>
                    <ChevronDown aria-hidden size={16} />
                  </span>
                </label>
                <p>
                  {mode === "ai"
                    ? "Groq will receive approved repository metadata and settings to plan slides. Only continue if you have permission to share them."
                    : "Build slides from verified findings and templates without sending data to an AI provider."}
                </p>
                <label className={s.choice}>
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => setReviewed(e.target.checked)}
                  />
                  I reviewed the repository findings and coverage.
                </label>
                <label className={s.choice}>
                  <input
                    type="checkbox"
                    checked={approved}
                    onChange={(e) => setApproved(e.target.checked)}
                  />
                  {mode === "ai"
                    ? "I approve sharing project metadata with Groq and spending 1 credit for a successful AI-assisted deck."
                    : "I approve spending 1 credit for a successful deterministic deck."}
                </label>
                <button
                  className="rd-btn rd-primary"
                  id="generate"
                  type="submit"
                  disabled={!approved || !reviewed}
                >
                  {status === "generating"
                    ? "Generating…"
                    : "Generate presentation"}
                </button>
              </>
            )}
          </fieldset>
          <p role="status" className={status === "error" ? s.error : undefined}>
            {message}
          </p>
        </form>
      </div>
    </div>
  );
}
