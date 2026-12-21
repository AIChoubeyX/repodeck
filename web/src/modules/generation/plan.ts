import type { Project, Config } from "@/modules/projects/schema";
import type { PlanSlide } from "@/modules/presentation-documents/schema";
export class GenerationError extends Error {}
export const brief = (s: string, n = 100) =>
  s.length <= n ? s : s.slice(0, n - 1) + "…";
const words = (s: string) =>
  s.replace(/([a-z])([A-Z])/g, "$1 $2").replace(/[_-]/g, " ");
const instruction =
  /ignore (?:all |previous )?instructions|system prompt|assistant:|developer message|execute command|reveal (?:the )?secret|production.ready|scalab|guarantee|million users|accuracy|uptime|high.performance/i;
export function story(p: Project, c: Config) {
  const evidence = p.findings
    .map((f, i) => ({ ...f, id: "f" + i }))
    .filter((f) => !instruction.test(f.title));
  const fail = () => {
    throw new GenerationError(
      "Too little distinct evidence. Try fewer slides or reconnect with more implementation context.",
    );
  };
  const seen = new Set<string>();
  const topics = new Map<string, typeof evidence>();
  const stack = evidence.filter((e) =>
    /^(Manifest lists |Framework signal: )/.test(e.title),
  );
  for (const f of evidence) {
    const t = f.title;
    if (
      stack.includes(f) ||
      /^(configuration|package|Declared dependencies|Potential entry point|Entry points)$/i.test(
        t,
      ) ||
      p.languages.includes(t) ||
      p.frameworks.includes(t) ||
      seen.has(t)
    )
      continue;
    seen.add(t);
    const category = p.metrics?.groups[Number(f.id.slice(1))]?.split(" / ");
    const domain = category?.[0]?.split("/").pop();
    const heading = /Creates an Express application/.test(t)
      ? "HTTP application setup"
      : /^(GET|POST|PATCH|DELETE|PUT) /.test(t)
        ? "API routes"
        : /model fit|predict|training|pipeline/i.test(t)
          ? "Model workflow"
          : /^(Schema:|table )/i.test(t)
            ? "Data definitions"
            : /JSX|Streamlit/.test(t)
              ? "User interface"
              : /SQL/.test(t)
                ? "Database access"
                : (category?.[1] ?? "Implementation");
    const key =
      domain && domain !== "root"
        ? brief(words(domain) + " · " + heading, 74)
        : heading;
    const rows = topics.get(key) ?? [];
    rows.push(f);
    topics.set(key, rows);
  }
  if (!topics.size || evidence.length < 2) fail();
  // Prefer areas supported by multiple independent observations over incidental UI helpers.
  const importance = (key: string, rows: typeof evidence) => {
    const signal = rows.some((f) =>
      /^(GET|POST|PATCH|DELETE|PUT) |model fit|model prediction|SQL operation/.test(
        f.title,
      ),
    );
    return (
      Math.min(3, rows.length) * 4 +
      (signal ? 6 : 0) +
      (/Background jobs|Business service|Controller|Model workflow|Page|API routes|Identity|Processing/.test(
        key,
      )
        ? 7
        : 0) -
      (/Utility|Tests|Entry|Implementation|Component/.test(key) ? 5 : 0)
    );
  };
  const ranked = Array.from(topics, ([key, rows]) => ({ key, rows })).sort(
    (a, b) => importance(b.key, b.rows) - importance(a.key, a.rows),
  );
  if (c.purpose.startsWith("Research"))
    ranked.sort(
      (a, b) =>
        Number(/Model|Data/.test(b.key)) - Number(/Model|Data/.test(a.key)),
    );
  if (c.purpose.startsWith("Product"))
    ranked.sort(
      (a, b) =>
        Number(/Page|interface/.test(b.key)) -
        Number(/Page|interface/.test(a.key)),
    );
  const headings = ranked.map((g) => g.key);
  const links = p.metrics?.imports ?? [];
  const overview = c.purpose.startsWith("Interview")
    ? "Implementation walkthrough"
    : c.purpose.startsWith("College")
      ? "Project scope"
      : c.purpose.startsWith("Product")
        ? "What to demonstrate"
        : c.purpose.startsWith("Research")
          ? "Methods in the repository"
          : "System overview";
  const plan: PlanSlide[] = [];
  function add(
    type: PlanSlide["type"],
    title: string,
    items: string[],
    ids: string[] = [],
    notes = "",
  ) {
    plan.push({
      type,
      title,
      items: items
        .slice(0, 4)
        .map((x) => brief(x, type === "title" ? 240 : 100)),
      evidenceIds: ids,
      notes: notes || brief(items.join(". "), 600),
    });
  }
  add("title", c.title, c.subtitle ? [c.subtitle] : [], [], c.purpose);
  const files = [...new Set(evidence.map((f) => f.path))];
  add(
    "overview",
    overview,
    [p.name + " · " + p.languages.join(", "), ...headings.slice(0, 3)],
    ranked
      .map((g) => g.rows)
      .slice(0, 3)
      .map((g) => g[0].id),
    "Walk through the implementation signals in " +
      p.name +
      ". These are source observations, not runtime guarantees.",
  );
  const tech = [
    ...(p.languages.length
      ? ["Source languages: " + p.languages.join(", ")]
      : []),
    ...(p.frameworks.length
      ? ["Detected or declared: " + p.frameworks.join(", ")]
      : []),
  ];
  const hasStack = tech.length > 0;
  const diagram = links.length > 0 && c.count > 5;
  const slots = c.count - 3 - Number(hasStack) - Number(diagram);
  if (slots < 1) fail();
  const groups = ranked.map((g) => ({ ...g, rows: [...g.rows] }));
  if (groups.length > slots) {
    const keep = groups.splice(slots);
    for (const g of keep) {
      const same = groups.find(
        (k) => k.key.split(" · ")[0] === g.key.split(" · ")[0],
      );
      if (same && same.rows.length < 4 && same.key.includes(" \u00b7 ")) {
        same.rows.push(...g.rows);
        same.key = same.key.split(" \u00b7 ")[0] + " module";
      }
    }
  }
  while (groups.length < slots) {
    const largest = groups.reduce((a, b) =>
      a.rows.length >= b.rows.length ? a : b,
    );
    if (largest.rows.length < 2) fail();
    const next = largest.rows.splice(Math.ceil(largest.rows.length / 2));
    groups.push({
      key: brief(
        largest.key.split(" · ")[0] +
          " · " +
          words(next[0].title.replace(/^Declares /, "")),
        90,
      ),
      rows: next,
    });
  }
  if (hasStack)
    add(
      "stack",
      "Technology inventory",
      tech,
      stack.map((e) => e.id),
      "Languages come from file types. Framework signals can come from manifests alone.",
    );
  if (diagram)
    add(
      "architecture",
      "Local import relationships",
      links.slice(0, 4),
      [],
      "Arrows point from an importing file to its local dependency. Imports do not establish runtime data flow.",
    );
  for (const { key, rows } of groups) {
    const subset = rows.slice(0, 4);
    const items = subset.map((f) => {
      const t = f.title;
      if (t.startsWith("Declares ")) return "Defines " + words(t.slice(9));
      if (/^(GET|POST|PATCH|DELETE|PUT) /.test(t)) return "Route · " + t;
      if (t === "Returns JSX markup")
        return "Renders a JSX interface in " + f.path.split("/").pop();
      return t;
    });
    add(
      "feature",
      key,
      items,
      subset.map((r) => r.id),
      brief(
        subset
          .map((r) => r.title + " in " + r.path + " at line " + r.line)
          .join(". "),
        1100,
      ),
    );
  }
  const analyzed = p.metrics?.analyzed ?? p.coverage.selected;
  add(
    "conclusion",
    "Evidence and limits",
    [
      analyzed + " of " + p.coverage.total + " discovered files analyzed",
      files.length + " files cited in the approved findings",
      p.metrics?.warnings[0] ?? "Runtime behavior remains unverified",
    ],
    [],
    "Review the cited source locations before presenting conclusions.",
  );
  return { plan, evidence };
}
