import type { Project, Config } from "@/modules/projects/schema";
import type { PlanSlide } from "@/modules/presentation-documents/schema";
import { intelligence, suspect } from "../../../../cli/src/semantic";
export { intelligence };
export class GenerationError extends Error {}
export function story(p: Project, c: Config) {
  const r = intelligence(p);
  if (r.eligibility.status !== "eligible")
    throw new GenerationError(
      r.eligibility.reason + " " + r.eligibility.action,
    );
  const fail = () => {
    throw new GenerationError(
      "Too little distinct evidence. Try five slides or reconnect with more implementation context.",
    );
  };
  if ([c.title, c.subtitle, c.description ?? ""].some((t) => suspect.test(t)))
    throw new GenerationError(
      "Remove sensitive or unsupported wording from your settings.",
    );
  const plan: PlanSlide[] = [];
  type Point = { text: string; id: string };
  const add = (
    type: PlanSlide["type"],
    title: string,
    rows: Point[],
    notes = "",
    extra: string[] = [],
  ) => {
    if (!rows.length) fail();
    const ids = [...new Set([...rows.map((row) => row.id), ...extra])];
    plan.push({
      type,
      title,
      items: rows.map((row) => row.text),
      evidenceIds: ids,
      notes: notes || rows.map((row) => row.text).join(". "),
    });
  };
  const ml = r.category === "AI/ML project",
    interview = c.purpose.startsWith("Interview"),
    research = c.purpose.startsWith("Research");
  const skills = [...r.features, ...r.methods];
  const lead = skills[0];
  const point = (text: string, id = lead.id) => ({ text, id });
  const subject =
    r.features[0]?.text.replace(/ via [A-Z]+$/, "") ?? "Model training";
  const cli = r.category === "CLI application";
  const has = (role: string) => r.methods.find((m) => m.role === role);
  const output = has("JSON"),
    input = has("CSV"),
    sql = has("SQL");
  const noun =
    subject.split(" ").slice(1).join(" ").replace(/^a /, "") || "the model";
  const subtitle = c.subtitle || r.purpose;
  add("title", c.title, [point(subtitle)], c.purpose, r.purposeEvidence);
  const doc = r.documentation.find(
    (d) => d.key === "purpose" && d.status === "implemented",
  );
  const scope = ml
    ? "Prediction target · " + noun
    : cli && input
      ? "Input · rows from a CSV file"
      : r.category === "Full-stack application"
        ? "User interface and HTTP endpoints for " + noun
        : r.category + " · " + subject;
  const transformation = r.methods.find((m) =>
    /^(Group|Match) rows by /.test(m.text),
  );
  const objective =
    cli && transformation && output
      ? transformation.text +
        " and return " +
        (output ? "JSON" : "matching rows")
      : ml && r.methods.some((m) => m.text.startsWith("Compare"))
        ? "Evaluate predictions against observed values"
        : cli && output
          ? "Return " + noun + " as structured JSON"
          : sql
            ? "Support " + noun + " operations with SQL storage"
            : (r.features[1]?.text ?? r.methods[0]?.text ?? r.purpose);
  const intro = [
    point(scope),
    point(
      objective,
      ml
        ? r.methods.at(-1)!.id
        : ((cli ? (transformation ?? output) : sql)?.id ?? lead.id),
    ),
  ];
  if (doc) intro[1] = point(doc.text, doc.id);
  if (c.description) intro.unshift(point("Owner context — " + c.description));
  add(
    "overview",
    interview
      ? "What I can demonstrate"
      : research
        ? "Research objective"
        : "Purpose and objectives",
    intro,
    "Scope inferred from the approved implementation. Owner context is self-reported.",
    [...r.purposeEvidence, ...r.methods.map((m) => m.id)],
  );
  const components = r.modules.slice(0, 4).map((path) => {
    const ops = skills.filter((f) => f.path === path);
    return point(
      path.split("/").pop() +
        " — " +
        ops
          .slice(0, 2)
          .map((o) => o.text)
          .join(" / "),
      ops[0].id,
    );
  });
  const edges = r.imports.slice(0, 2);
  const label = (path: string) => {
    const ops = skills.filter((f) => f.path === path);
    return (
      path.split("/").pop() +
      " · " +
      (ops.some((o) => o.role === "API")
        ? "HTTP endpoints"
        : ops
            .slice(0, 2)
            .map((o) => o.text)
            .join(" / "))
    );
  };
  const evidence = [...r.evidence];
  const architecture = edges.length
    ? edges
        .map((text, i) => {
          const id = "edge" + i;
          const path = text.split(" -> ")[0];
          evidence.push({ id, path, line: 1, title: "Import summary " + text });
          return point(text.split(" -> ").map(label).join(" -> "), id);
        })
        .concat(
          components
            .filter(
              (_, i) =>
                !edges.some((e) => e.split(" -> ").includes(r.modules[i])),
            )
            .slice(0, 2),
        )
    : components.length === 1 && skills.length > 2
      ? [
          point("Module · " + r.modules[0]),
          ...skills
            .filter((m) => m.role !== "operation" && m.role !== "method")
            .slice(0, 2)
            .map((m) => point(m.role + " · " + m.text, m.id)),
        ]
      : components;
  add(
    "architecture",
    edges.length
      ? "Architecture · local imports"
      : r.modules.length === 1
        ? "Inside the implementation"
        : "System components",
    architecture,
    edges.length
      ? "Each arrow goes from an importing module to its dependency. Import metadata does not establish runtime flow."
      : "Responsibilities grouped by source file. No dependency is inferred.",
    skills.map((s) => s.id),
  );
  const techniques = r.methods.filter(
    (m) =>
      !(
        m.text === "Query the database using SQL" &&
        r.methods.some((n) => n.role === "SQL" && n.id !== m.id)
      ),
  );
  const workflow = ml
    ? techniques
        .slice()
        .sort(
          (a, b) =>
            r.evidence.find((f) => f.id === a.id)!.line -
            r.evidence.find((f) => f.id === b.id)!.line,
        )
    : techniques;
  const domain = r.features.filter((f) => f.role === "operation");
  const api = r.features.filter((f) => f.role === "API");
  const short = c.count === 5;
  const question = ml
    ? "How large are the errors on unseen data?"
    : cli && transformation
      ? "What happens when " +
        transformation.text.split(" by ")[1] +
        " is missing?"
      : cli
        ? "How are malformed input rows handled?"
        : sql
          ? "What happens when a database write fails?"
          : "How are missing inputs handled?";
  const review = [
    point(
      "Evidence — " +
        r.analyzed +
        " of " +
        p.coverage.total +
        " files analyzed",
    ),
    point("Open question — " + question),
  ];
  if (r.tests.length)
    review.unshift(
      point(
        "Automated tests are present. Results were not collected.",
        r.tests[0].id,
      ),
    );
  if (short) {
    const endpoints = api.map((f) =>
      point(
        "HTTP endpoint · " + r.evidence.find((e) => e.id === f.id)!.title,
        f.id,
      ),
    );
    const rows: Point[] =
      c.focus === "operations"
        ? [...domain, ...workflow]
        : ml
          ? [
              ...workflow.filter((m) =>
                /missing|held-out|Estimate the|Evaluate with/.test(m.text),
              ),
              ...workflow.filter((m) => /Fit the|Compare/.test(m.text)),
              ...workflow,
            ]
          : cli
            ? [
                input ?? has("CLI"),
                transformation,
                ...domain.slice(0, 1),
                output,
              ].filter((m): m is typeof lead => !!m)
            : [
                ...domain.slice(0, 2),
                ...endpoints.slice(0, c.focus === "api" ? 2 : 1),
                ...(sql ? [sql] : workflow.slice(0, 1)),
              ];
    add(
      "workflow",
      ml
        ? "From observations to predictions"
        : r.category === "CLI application"
          ? "Command-line workflow"
          : "How it works",
      [...new Set(rows)].slice(0, 4),
      "",
      skills.map((m) => m.id),
    );
  } else {
    const core =
      c.focus === "api" && api.length ? api : domain.length ? domain : api;
    const detail = workflow.slice(2);
    if (
      workflow.length < 2 ||
      !core.length ||
      !r.stack.length ||
      skills.length < c.count - 2
    )
      fail();
    add(
      "workflow",
      ml
        ? "Data preparation"
        : interview
          ? "Implementation walkthrough"
          : "Workflow and methods",
      workflow.slice(0, 2),
    );
    add(
      "feature",
      ml
        ? "Training and evaluation"
        : c.purpose.startsWith("Product")
          ? "What users can do"
          : "Core capabilities",
      core.slice(0, 3),
    );
    add("stack", "Technologies and roles", r.stack.slice(0, 4));
    if (c.count >= 10) {
      if (!detail.length) fail();
      add(
        "highlight",
        ml ? "Model implementation" : "Implementation details",
        detail.slice(0, 3),
      );
    }
    const extra = [
      ...core.slice(3),
      ...detail.slice(3),
      ...(domain.length ? api : []),
    ];
    for (let i = 10; i < c.count; i++) {
      const group = extra.splice(0, 2);
      if (group.length < 2) fail();
      add("feature", "Inside " + group[0].path.split("/").pop(), group);
    }
    add("comparison", "Strengths and limitations", [
      point("Supported operation · " + subject),
      ...review,
    ]);
    if (c.count >= 10)
      add("future", "Proposed next steps", [
        point("Test edge cases for " + subject.toLowerCase()),
        point(
          "Measure " +
            (ml
              ? "prediction error on unseen examples"
              : "behavior with representative inputs for " +
                subject.toLowerCase()),
        ),
      ]);
  }
  add(
    "conclusion",
    short ? "Strengths and limits" : "Conclusion",
    short
      ? [
          point(
            ml
              ? "The code covers both model fitting and prediction"
              : cli && input && output
                ? "The command combines CSV input with JSON output"
                : sql
                  ? "The implementation combines " +
                    noun +
                    " operations with SQL queries"
                  : subject,
          ),
          ...review,
        ]
      : [
          point(
            sql
              ? "SQL queries support the " + noun + " workflow"
              : "The project can " + subject.toLowerCase(),
          ),
          point(
            "Demonstration goal — " +
              (domain[1]?.text ?? lead.text).toLowerCase() +
              " with a representative input",
          ),
        ],
    "",
    skills.map((m) => m.id),
  );
  return { plan, evidence };
}
