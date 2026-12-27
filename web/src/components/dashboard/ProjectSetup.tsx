"use client";

import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import {
  GitBranch,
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
  type Config,
  type Project,
  type Presentation,
} from "@/modules/projects/schema";
import { story, intelligence } from "@/modules/generation/plan";
import { config as settings } from "@/modules/projects/schema";
import { TemplateGallery } from "./TemplateGallery";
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
  const [mode, setMode] = useState<"deterministic" | "ai" | "">("");
  const busy =
    status === "saving" || status === "generating" || status === "generated";
  const review = intelligence(project);
  const [current, setCurrent] = useState<Config>(
    config ?? {
      title: presentation.title,
      subtitle: "",
      count: 5,
      aspect: "16:9",
      purpose: purposes[0],
      font: fonts[0],
      template: templates[0],
    },
  );
  let outline: string[] = [],
    warning = "";
  try {
    outline = story(project, settings.parse(current)).plan.map((s) => s.title);
  } catch (e) {
    warning =
      e instanceof Error && e.name !== "ZodError"
        ? e.message
        : "Check the presentation settings.";
  }
  const eligible =
    credits !== null && credits > 0 && review.eligibility.status === "eligible";
  function values(form: HTMLFormElement) {
    const fields = Object.fromEntries(new FormData(form));
    if (!fields.description) delete fields.description;
    if (fields.focus === "default") delete fields.focus;
    return { ...fields, count: Number(fields.count) };
  }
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
    if (generate && (!mode || !!warning || !eligible || !approved || !reviewed))
      return;
    const fields = values(e.currentTarget);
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
        New presentation
      </div>
      <h1>{project.name}</h1>
      <div className={s.columns}>
        <div className={s.overview}>
          <section className={s.panel}>
            <h2>
              <GitBranch aria-hidden size={19} />
              Project review
            </h2>
            <p>
              <strong>
                {review.category} · {review.eligibility.status}
              </strong>{" "}
              ({review.eligibility.confidence} confidence)
            </p>
            <p>{review.purpose}</p>
            <p>
              {review.eligibility.reason} {review.eligibility.action}
            </p>
            <h3>Key findings</h3>
            <ul>
              {review.features.slice(0, 2).map((f) => (
                <li key={f.id}>{f.text}</li>
              ))}
            </ul>
            <details className={s.inspect}>
              <summary>
                Technical details <ChevronDown size={14} />
              </summary>
              <h3>Capabilities and methods</h3>
              <ul>
                {[...review.features, ...review.methods]
                  .slice(0, 7)
                  .map((f) => (
                    <li key={f.id}>{f.text}</li>
                  ))}
              </ul>
              <h3>Architecture</h3>
              <p style={{ overflowWrap: "anywhere" }}>
                {review.imports.length
                  ? "Local imports · " + review.imports.join(", ")
                  : "No verified links"}
              </p>
              <p style={{ overflowWrap: "anywhere" }}>
                {review.modules.join(", ")}
              </p>
              {review.documentation.map((d) => (
                <p key={d.id}>
                  <strong>
                    {d.key} · {d.status}
                  </strong>{" "}
                  {d.text}
                </p>
              ))}
            </details>
            <p>{review.limitations[review.limitations.length - 1]}</p>
            <dl>
              {[
                ["Languages", project.languages.join(", ") || "None detected"],
                [
                  "Frameworks",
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
              Source inspection
            </h2>
            <details className={s.inspect}>
              <summary>
                Inspect source findings <ChevronDown size={14} />
              </summary>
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
            </details>
          </section>
        </div>
        <form
          className={s.panel}
          onSubmit={save}
          onChange={(e) => {
            const parsed = settings.safeParse(values(e.currentTarget));
            if (parsed.success) setCurrent(parsed.data);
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
                value={config?.count ?? 5}
                options={counts}
              />
              <Choice
                name="aspect"
                label="Aspect ratio"
                value={config?.aspect ?? "16:9"}
                options={aspects}
              />
            </div>
            <div className={s.pair}>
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
            </div>
            <details>
              <summary>
                Advanced preferences <ChevronDown size={14} />
              </summary>
              <label>
                Project description (owner context, unverified)
                <input
                  name="description"
                  maxLength={125}
                  defaultValue={config?.description ?? ""}
                  placeholder={review.purpose}
                />
              </label>
              <label>
                Outline emphasis
                <select name="focus" defaultValue={config?.focus ?? "default"}>
                  <option value="default">Recommended</option>
                  <option value="operations">Domain operations</option>
                  <option value="api">API endpoints</option>
                </select>
              </label>
            </details>
            <h2>Design template</h2>
            <TemplateGallery config={current} />
            <button className={s.save} type="submit">
              {status === "saving" ? "Saving…" : "Save configuration"}
            </button>

            <p>Saving settings uses no credits.</p>
          </fieldset>
          <fieldset className={s.generate} disabled={busy}>
            <h2>Proposed outline</h2>
            {warning ? (
              <p role="alert">{warning}</p>
            ) : (
              <ol>
                {outline.map((title, i) => (
                  <li key={i}>
                    {i + 1}. {title}
                  </li>
                ))}
              </ol>
            )}
            <h2>Generate presentation</h2>
            {credits === null || credits === 0 ? (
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
                      <option value="" disabled>
                        Choose a mode
                      </option>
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
                    ? "Groq will receive approved paths, documentation excerpts, identifiers, line findings and project context to investigate and plan slides. Only continue if you have permission to share them."
                    : "Build slides from verified findings and templates without sending data to an AI provider."}
                </p>
                <label className={s.choice}>
                  <input
                    type="checkbox"
                    checked={reviewed}
                    onChange={(e) => {
                      setReviewed(e.target.checked);
                      setApproved(false);
                    }}
                  />
                  I reviewed the repository findings and coverage.
                </label>
                <label className={s.choice}>
                  <input
                    type="checkbox"
                    disabled={!reviewed || !mode}
                    checked={approved}
                    onChange={(e) => setApproved(e.target.checked)}
                  />
                  {mode === "ai"
                    ? "I approve sharing project metadata with Groq and spending 1 credit for a successful AI-assisted deck."
                    : "I approve spending 1 credit for a successful deterministic deck."}
                </label>
                <button
                  className={s.primary}
                  id="generate"
                  type="submit"
                  disabled={
                    !eligible || !!warning || !mode || !approved || !reviewed
                  }
                >
                  {status === "generating"
                    ? "Verifying evidence, planning and creating slides…"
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
