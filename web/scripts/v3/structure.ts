import { posix } from "node:path";
import type { Chunk } from "../../../cli/src/chunks";
import type { EvidenceGraph } from "../../../cli/src/graph";
import { suspect } from "../../../cli/src/semantic";

export const signals = {
  problem: /\b(?:problem|motivation|challenge|manual|instead of)\b/i,
  users: /\b(?:users?|audience|developers?|customers?|admins?)\b/i,
  identity: /^# |\.name\(|\btitle\s*[:=]/im,
  purpose: /^# |description\(|\b(?:provides|allows|enables|builds?|helps)\b/i,
  capabilities:
    /\.command\(|\bonClick=|\.addText\(|\bdrawText\(|\.fit\(|\bexport (?:async )?function /,
  entry: /__main__|\.listen\(|\.command\(|createRoot\(|\.parseAsync\(/,
  interface: /onClick|useState|<button|\.command\(|input\(/,
  workflows: /\bawait |\.then\(|pipeline|\.fit\(|\.predict\(|\breturn \w+\(/,
  components: /\b(?:class|function|def|service) \w+/,
  communication: /fetch\(|\.rpc\(|\.post\(|\.send\(|\.emit\(|\bawait \w+\(/,
  security:
    /verify\w*\(|authenticat|signIn|sessionCookie|authorize|\.uid\b|access denied/i,
  storage:
    /\.rpc\(|\.save\(|\.insert\(|\b(?:create table|select .+ from|insert into|transaction)\b/i,
  integrations:
    /fetch\(|createClient\(|initializeApp\(|\.rpc\(|\bhttps:\/\/|\.connect\(/,
  features: /\.fit\(|predict\(|embed\(|reciprocal\(|cosine\(|bm25|transform\(/i,
  reliability: /catch\s*[({]|throw new |except |retry/i,
  strengths:
    /\.safeParse\(|\.validate\(|confirm\(|verify\w*\(|\.check\(|\.approve\b/,
  limitations:
    /unsupported|unavailable|disabled|exceeded|quota|too large|mismatch/i,
  routes:
    /\b(?:router|app)\.(get|post|delete|put)\(|export (?:async )?function (GET|POST|DELETE|PUT|PATCH)\(/,
  training: /train_test_split|\.fit\(/,
  evaluation: /accuracy_score|\.evaluate\(/,
  inference: /\.predict\(/,
};
export type Objective = keyof typeof signals;
export const objectives = Object.keys(signals) as Objective[];
const nonRuntime = new Set([
  "experimental",
  "development",
  "test",
  "fixture",
  "generated",
  "deprecated",
  "planned",
  "documentation",
  "configuration",
]);
export function structure(g: EvidenceGraph) {
  const files = new Map<string, Chunk[]>();
  for (const c of g.chunks.values()) {
    const group = files.get(c.path) ?? [];
    group.push(c);
    files.set(c.path, group);
  }
  const declared = new Map<string, string>(),
    packages: string[] = [],
    frameworks = new Set<string>();
  const readme = [...files]
    .filter(([p]) => /README\.md$/i.test(p))
    .flatMap(([, cs]) => cs.map((c) => c.content))
    .join("\n");
  for (const [p, list] of files) {
    const dir = posix.dirname(p);
    function register(raw: unknown, status: string) {
      if (typeof raw !== "string") return;
      for (const word of raw.split(/[\s"']+/)) {
        if (
          !/^[\w./-]+\.[cm]?[jt]sx?$|^[\w./-]+\.py$/.test(word) ||
          word.includes("..")
        )
          continue;
        const target = posix.join(dir, word);
        for (const file of [
          target,
          target
            .replace(/(^|\/)(dist|build)\//, "$1src/")
            .replace(/\.js$/, ".ts"),
        ]) {
          if (files.has(file) && (!declared.has(file) || status === "entry"))
            declared.set(file, status);
        }
      }
    }
    if (/(^|\/)package\.json$/.test(p)) {
      try {
        const m = JSON.parse(list.map((c) => c.content).join("\n"));
        if (
          typeof m.name === "string" &&
          /^[\w@./-]{1,80}$/.test(m.name) &&
          !suspect.test(m.name)
        )
          packages.push(m.name);
        for (const dep of Object.keys(m.dependencies ?? {}))
          if (
            /^(?:next|react|vue|express|firebase|fastify|@supabase\/supabase-js|nestjs|svelte)$/.test(
              dep,
            )
          )
            frameworks.add(dep);
        for (const bin of typeof m.bin === "string"
          ? [m.bin]
          : Object.values(m.bin ?? {}))
          register(bin, "entry");
        register(m.main, "entry");
        for (const [key, cmd] of Object.entries(m.scripts ?? {}))
          register(
            cmd,
            /^(start|serve|start:prod)$/.test(key)
              ? "entry"
              : /experiment|eval|^v\d/i.test(key)
                ? "experimental"
                : "development",
          );
      } catch {
        /* Unparseable manifests confer no execution status. */
      }
    }
    if (/(?:Dockerfile|Procfile|deployment\.ya?ml)$/i.test(p))
      for (const c of list)
        for (const line of c.content.split("\n"))
          if (/CMD|ENTRYPOINT|command|web:/.test(line)) register(line, "entry");
  }
  const status = new Map<string, string>();
  for (const [path, group] of files) {
    const text = group.map((c) => c.content).join("\n");
    const runtime =
      /\.listen\(|\.parseAsync\(|__name__\s*==\s*['"]__main__|createRoot\(/.test(
        text,
      );
    const route =
      /\/(?:page|route|layout)\.[jt]sx?$/.test(path) &&
      /export (?:default|async function (?:GET|POST|PATCH|DELETE|PUT))/.test(
        text,
      );
    const evidence = declared.get(path);
    status.set(
      path,
      /(?:^|\/)fixtures?\//i.test(path)
        ? "fixture"
        : /generated file|do not edit/i.test(text.slice(0, 200))
          ? "generated"
          : group[0].role === "Test" &&
              (/(?:^|\/)(?:tests?|specs?)\/|\.(test|spec)\./.test(path) ||
                /^\s*(?:it|test|describe)\s*\(/m.test(text))
            ? "test"
            : /@deprecated/.test(text.slice(0, 180))
              ? "deprecated"
              : group[0].role === "Documentation"
                ? /^(?:# )?(?:roadmap|planned)/i.test(text)
                  ? "planned"
                  : "documentation"
                : group[0].role === "Configuration"
                  ? "configuration"
                  : (evidence ??
                    (route
                      ? "route"
                      : runtime || readme.includes("node " + path)
                        ? "entry"
                        : /\/(?:experiments?|prototype)\//.test("/" + path)
                          ? "experimental"
                          : /(^|\/)scripts\//.test(path)
                            ? "development"
                            : "candidate")),
    );
  }
  const calls = g.edges.filter(
    (e) => e.status === "verified" && e.type === "calls" && e.from !== e.to,
  );
  for (const e of calls) {
    const a = g.chunks.get(e.from),
      b = g.chunks.get(e.to);
    if (
      a &&
      b &&
      ["entry", "route"].includes(status.get(a.path)!) &&
      status.get(b.path) === "candidate"
    )
      status.set(b.path, "reachable");
  }
  const active = (c: Chunk) => !nonRuntime.has(status.get(c.path)!);
  const score = (c: Chunk) =>
    !active(c)
      ? status.get(c.path) === "documentation"
        ? -10
        : -120
      : c.type === "import"
        ? -70
        : (status.get(c.path) === "entry" ? 25 : 0) +
          (/function|class|route|method/.test(c.type) ? 15 : 0) +
          (/\b(?:await|return|throw)\b/.test(c.content) ? 10 : 0);
  const ordered = [...g.chunks.values()].sort((a, b) => score(b) - score(a));
  const paths = (type: string) =>
    [...status]
      .filter(([p, t]) => type === t && !suspect.test(p))
      .map(([p]) => p)
      .slice(0, 8);
  const available = objectives.filter((o) =>
    ordered.some(
      (c) =>
        active(c) &&
        (!["training", "evaluation", "inference"].includes(o) ||
          /^(?:py|ipynb|r)$/i.test(c.fileType) ||
          /tensorflow|torch|scikit/.test(c.content)) &&
        signals[o].test(c.content),
    ),
  );
  const modules = new Map<string, Set<string>>();
  for (const c of ordered)
    if (active(c) && !suspect.test(c.module)) {
      const r = modules.get(c.module) ?? new Set();
      if (
        c.role !== "Unknown" &&
        (c.role !== "ML pipeline" || available.includes("training"))
      )
        r.add(c.role);
      modules.set(c.module, r);
    }
  const summary = {
    structuralOnly: true,
    examples: [...modules.keys()].slice(0, 12).map((module) => {
      const source = ordered.find(
        (c) =>
          c.module === module &&
          active(c) &&
          c.symbol &&
          c.type !== "import" &&
          !suspect.test(c.path + " " + c.symbol),
      );
      return source
        ? [module, source.path, source.symbol.slice(0, 55)]
        : [module];
    }),
    packages,
    frameworks: [...frameworks],
    category: available.includes("routes")
      ? available.includes("interface")
        ? "full stack"
        : "backend"
      : available.includes("training")
        ? "machine learning"
        : ordered.some((c) => /\.command\(/.test(c.content))
          ? "CLI"
          : "unspecified",
    entries: paths("entry"),
    routes: [
      ...new Set([
        ...ordered
          .filter(
            (c) =>
              active(c) &&
              signals.routes.test(c.content) &&
              !suspect.test(c.path),
          )
          .map((c) => c.path),
        ...paths("route"),
      ]),
    ].slice(0, 10),
    directories: [
      ...new Set(
        ordered
          .filter((c) => !suspect.test(c.path))
          .map((c) => c.path.split("/")[0]),
      ),
    ].slice(0, 12),
    services: [
      ...new Set(
        ordered
          .filter(
            (c) =>
              active(c) &&
              c.role === "Business service" &&
              !suspect.test(c.path),
          )
          .map((c) => c.path),
      ),
    ].slice(0, 5),
    persistence: [
      ...new Set(
        ordered
          .filter(
            (c) =>
              active(c) &&
              signals.storage.test(c.content) &&
              !suspect.test(c.path),
          )
          .map((c) => c.path),
      ),
    ].slice(0, 4),
    experimental: paths("experimental"),
    development: paths("development"),
    tests: paths("test"),
    modules: [...modules]
      .slice(0, 18)
      .map(([m, r]) => [m, ...[...r].slice(0, 3)]),
    relationships: calls
      .filter((e) => !suspect.test(e.path))
      .slice(0, 5)
      .map((e) => [g.chunks.get(e.from)?.symbol, g.chunks.get(e.to)?.symbol])
      .filter((x) => !suspect.test(x.join(" "))),
    signals: available,
  };
  return { summary, status, ordered, active, score, available, calls };
}
