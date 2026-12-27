import type { Knowledge } from "../../../../cli/src/knowledge";
import type { Project, Config } from "@/modules/projects/schema";
import type { PlanSlide } from "@/modules/presentation-documents/schema";
import { intelligence, suspect } from "../../../../cli/src/semantic";
export { intelligence };
export class GenerationError extends Error {}
export function story(p: Project, c: Config, r = intelligence(p)) {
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
  const k = r.knowledge;
  if (
    !k ||
    k.status !== "complete" ||
    !k.capabilities.length ||
    !k.workflow.length
  )
    throw new GenerationError(
      "Incomplete analysis. A project purpose and coherent workflow could not be confirmed. Reconnect a focused application directory.",
    );
  if (k.modules.some((m) => m.type === "storage") && k.problem)
    return linkedStory(k, c);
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
  const subtitle = c.subtitle || k.purpose.text;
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
  const roleLabel = (ops: typeof skills) =>
    ops.some((o) => o.role === "API")
      ? "Request handling"
      : ops.some((o) => o.role === "SQL")
        ? "Data access"
        : ops.some((o) => o.role === "UI")
          ? "User interface"
          : "Application logic";
  const components = r.modules.slice(0, 4).map((path) => {
    const ops = skills.filter((f) => f.path === path);
    return point(
      roleLabel(ops) +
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
      roleLabel(ops) +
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
          const edge = k.relationships.find(
            (e) => e.from + " -> " + e.to === text,
          );
          const line =
            k.evidence.find((e) => edge?.refs.includes(e.id))?.line ?? 1;
          evidence.push({
            id,
            path,
            line,
            title: "Relationship " + text.split(" -> ").map(label).join(" -> "),
          });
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
          point("Responsibility · " + subject),
          ...skills
            .filter((m) => m.role !== "operation" && m.role !== "method")
            .slice(0, 2)
            .map((m) => point(m.role + " · " + m.text, m.id)),
        ]
      : components;
  add(
    "architecture",
    edges.length
      ? "How the modules depend on each other"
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

type Statement = Knowledge["purpose"];
function linkedStory(k: Knowledge, c: Config) {
  const plan: PlanSlide[] = [];
  const add = (
    type: PlanSlide["type"],
    title: string,
    claims: Statement[],
    notes?: string,
  ) => {
    if (!claims.length)
      throw new GenerationError(
        "Incomplete analysis. No supporting evidence for " + title,
      );
    plan.push({
      type,
      title,
      items: claims.map((x) => x.text),
      notes: notes ?? claims.map((x) => x.text).join(". "),
      evidenceIds: [...new Set(claims.flatMap((x) => x.refs))],
    });
  };
  const evidence = k.evidence.map(({ id, path, line, title }) => ({
    id,
    path,
    line,
    title,
  }));
  const arrows = k.relationships
    .filter((e) => e.confirmed)
    .map((e) => {
      const text = e.from + " -> " + e.to;
      const f = k.evidence.find((a) => e.refs.includes(a.id))!;
      const id = "edge" + e.refs[0];
      evidence.push({
        id,
        path: f.path,
        line: f.line,
        title: "Relationship " + text,
      });
      return { text, refs: [id, ...e.refs] };
    });
  const proof = (text: string, source: Statement) => ({
    text,
    refs: source.refs,
  });
  const cap = k.capabilities,
    tech = k.implementation;
  const head = k.purpose;
  const short = c.count === 5,
    queued = k.modules.some((m) => m.type === "queue");
  add("title", c.title, [proof(c.subtitle || head.text, head)], head.text);
  add(
    "overview",
    c.purpose.startsWith("Research")
      ? "Research objective"
      : "The problem and the goal",
    [
      ...(c.description
        ? [proof("Owner context — " + c.description, head)]
        : []),
      k.problem!,
      proof("Goal · " + head.text, head),
    ],
  );
  if (!short) add("feature", "What the application supports", cap.slice(0, 4));
  add(
    "architecture",
    "How the components connect",
    arrows.slice(0, 4),
    k.relationships
      .slice(0, 4)
      .map((e) => e.from + ": " + e.text)
      .join(". "),
  );
  add(
    "workflow",
    queued ? "From input to scheduled work" : "From request to stored records",
    k.workflow.slice(0, 4),
    [...k.workflow, ...tech.slice(0, 2)].map((x) => x.text).join(". "),
  );
  if (!short) {
    add("highlight", "How the data fits together", k.entities);
    add(
      "workflow",
      queued ? "Inside the scheduling logic" : "Inside the write operation",
      [
        ...tech,
        ...k.integrations.filter(
          (x) =>
            !k.stack.includes(x) && !k.stack.some((s) => s.text === x.text),
        ),
      ].slice(0, 4),
    );
  }
  if (c.count >= 10) {
    add("stack", "Technology choices", k.stack.slice(0, 4));
    add(
      "highlight",
      "Runtime dependencies",
      k.modules
        .filter(
          (m) =>
            m.type === "queue" || m.type === "recovery" || m.type === "storage",
        )
        .map((m) => proof(m.name + " · " + m.text, m)),
    );
  }
  if (c.count >= 12) {
    add(
      "feature",
      "Request handling",
      k.modules
        .filter((m) => ["api", "interface", "service"].includes(m.type))
        .map((m) => proof(m.name + " · " + m.text, m)),
    );
    add(
      "highlight",
      "Processing boundaries",
      k.relationships
        .filter((e) => e.from !== k.modules[0]?.name)
        .map((e) => proof(e.from + " · " + e.text, e))
        .slice(0, 3),
    );
  }
  if (plan.length !== c.count - 1)
    throw new GenerationError(
      "Incomplete analysis. Choose a shorter deck for the available evidence.",
    );
  add(
    "conclusion",
    "What to demonstrate and verify",
    [
      proof(
        queued
          ? "Trace one batch from its parent record to the queued jobs"
          : "Trace a batch from its parent record to individual entries",
        head,
      ),
      proof(
        k.questions[0] ?? "Which outcomes still need runtime testing?",
        head,
      ),
    ],
    k.limitations.join(". "),
  );
  return { plan, evidence };
}
