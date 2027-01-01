import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { z } from "zod";
import { RepositoryIndex } from "../../../cli/src/retrieval";
import { EvidenceGraph } from "../../../cli/src/graph";
import { Registry, request, response } from "../../../cli/src/tools";
import { digest } from "../../../cli/src/chunks";
import { suspect } from "../../../cli/src/semantic";
import { tokens } from "../../../cli/src/ai/prompts";
import { HybridIndex } from "../../../cli/src/hybrid";
import { structure, signals, objectives } from "./structure";

export const ttl = 20 * 60_000;
const envelope = z.strictObject({
  owner: z.string(),
  nonce: z.uuid(),
  seq: z.number().int(),
  query: z.unknown(),
});
export type Source = z.infer<typeof response>["results"][number];
export function safe(s: string) {
  return (
    !suspect.test(s) &&
    !/(?:\.repodeck-local|\.env\b|references\/presentations|BEGIN .*KEY|https?:\/\/[^/\s]+@|[a-z]:\\|@[\w.-]+\.[a-z]+$)/im.test(
      s,
    )
  );
}
export class Investigation {
  replay: unknown[] = [];
  checkpoint = () => {};
  readonly tree;
  readonly aliases = new Map<string, Source>();
  readonly attempted = new Set<string>();
  readonly issues: { code: string; suggestion: string }[] = [];
  readonly pending = new Set<string>();
  readonly scan;
  readonly actions: unknown[] = [];
  readonly registry: Registry;
  readonly fingerprint: string;
  readonly overview;
  readonly nonce = randomUUID();
  readonly issued = new Map<string, Source>();
  readonly batches: string[][] = [];
  readonly timing: {
    sparseMs?: number;
    denseMs?: number;
    denseFallback?: boolean;
  } = {};
  readonly history: {
    tool: string;
    mode?: string;
    fallback: boolean;
    ms: number;
    hits: number;
  }[] = [];
  private seq = 0;
  private expires = Date.now() + ttl;
  constructor(
    root: string,
    private owner: string,
    readonly signal: AbortSignal,
    readonly graphEnabled = true,
    include?: (path: string, directory: boolean) => boolean,
    vectors?: string,
  ) {
    if (
      /(?:^|\/)(?:\.repodeck-local|references\/presentations)(?:\/|$)/i.test(
        realpathSync(root).replaceAll("\\", "/"),
      )
    )
      throw Error("Private directory");
    const i = new RepositoryIndex(root);
    this.scan = i.refresh({}, include);
    const g = new EvidenceGraph(i);
    this.tree = structure(g);
    this.registry = new Registry(
      g,
      new HybridIndex(i, undefined, vectors),
      (c) => (safe(c.path + " " + c.content) ? this.tree.score(c) : -400),
    );
    this.fingerprint = digest(i.scope + [...g.chunks.keys()].join(""));
    const chunks = [...g.chunks.values()].filter(
      (c) => safe(c.path + " " + c.content) && c.path.length <= 180,
    );
    if (!chunks.length) throw Error("No shareable source");
    this.overview = {
      ...this.tree.summary,
      languages: [...new Set(chunks.map((c) => c.language))].slice(0, 15),
      readme: chunks
        .find((c) => /^(?:\.\/)?readme/i.test(c.path))
        ?.content.slice(0, 550),
    };
  }
  get scope() {
    return this.registry.graph.scope;
  }
  check() {
    this.signal.throwIfAborted();
    if (Date.now() >= this.expires) throw Error("Expired");
    this.registry.graph.check(this.scope);
  }
  async execute(raw: unknown) {
    this.check();
    const { owner, nonce, seq, query } = envelope.parse(raw);
    if (
      owner !== this.owner ||
      nonce !== this.nonce ||
      seq !== this.seq ||
      seq >= 26
    )
      throw Error("Denied");
    const q = request.parse(query);
    if (
      q.scope !== this.scope ||
      ("id" in q && !this.issued.has(q.id)) ||
      (!this.graphEnabled && q.tool === "follow_dependencies")
    )
      throw Error("Denied");
    this.seq++;
    const start = Date.now();
    const prior = this.replay[this.seq - 1];
    let r: z.infer<typeof response>;
    if (prior) {
      const a = z
        .object({
          query: request,
          results: z.array(
            z.object({
              id: z.string(),
              start: z.number(),
              end: z.number(),
              path: z.string(),
            }),
          ),
          issue: response.shape.issue,
          semantic: response.shape.semantic,
          fallback: response.shape.fallback,
          mode: response.shape.mode,
        })
        .parse(prior);
      if (JSON.stringify(a.query) !== JSON.stringify(q))
        throw Error("Checkpoint tool mismatch");
      const results = a.results.map((e) => {
        const c = this.registry.graph.chunks.get(e.id);
        if (!c) throw Error("Stale checkpoint");
        const content =
          q.tool === "read_source_range"
            ? c.content
                .split("\n")
                .slice(e.start - c.start, e.end - c.start + 1)
                .join("\n")
            : c.content;
        return { ...e, content, tokens: c.tokens };
      });
      r = response.parse({
        scope: this.scope,
        tool: q.tool,
        results,
        tokens: results.reduce((n, e) => n + e.tokens, 0),
        issue: a.issue,
        mode: a.mode,
        semantic: a.semantic,
        fallback: a.fallback,
      });
    } else r = response.parse(await this.registry.execute(q, this.signal));
    this.check();
    if (r.tool !== q.tool || r.scope !== this.scope)
      throw Error("Response mismatch");
    const rows = r.results.filter((e) => {
      const c = this.registry.graph.chunks.get(e.id);
      if (
        !c ||
        c.path !== e.path ||
        e.start < c.start ||
        e.end > c.end ||
        e.content !==
          (q.tool === "read_source_range"
            ? c.content
                .split("\n")
                .slice(q.start - c.start, q.end - c.start + 1)
                .join("\n")
            : c.content)
      )
        throw Error("Invalid range");
      return safe(e.content + " " + e.path) && e.path.length <= 180;
    });
    for (const row of rows) this.register(row);
    const issue =
      r.issue ??
      (!rows.length
        ? { code: "excluded", suggestion: "Use another approved source." }
        : undefined);
    if (issue) this.issues.push(issue);
    this.batches.push(rows.map((r) => r.id));
    this.actions.push({
      query: q,
      issue,
      semantic: r.semantic,
      fallback: r.fallback,
      mode: r.mode,
      replayed: !!prior,
      results: rows.map(({ path, start, end, id }) => ({
        path,
        start,
        end,
        id,
      })),
    });
    this.history.push({
      tool: q.tool,
      mode: r.mode,
      fallback: !!r.fallback,
      ms: Date.now() - start,
      hits: rows.length,
    });
    this.checkpoint();
    return rows;
  }
  register(row: Source, excerpt = false) {
    const c = this.registry.graph.chunks.get(row.id)!;
    const key =
      "E" +
      digest(
        JSON.stringify([
          this.scope,
          this.fingerprint,
          row.path,
          row.start,
          row.end,
          digest(row.content),
          c.type,
          row.id,
        ]),
      ).slice(0, 12);
    this.aliases.set(key, row);
    if (!excerpt) this.issued.set(row.id, row);
    return key;
  }
  async attempt(fields: Record<string, unknown>) {
    this.check();
    const normalized = request.safeParse({ scope: this.scope, ...fields });
    if (!normalized.success) {
      this.issues.push({
        code: "unsupported",
        suggestion: "Check required fields and tool names.",
      });
      return [];
    }
    const key = JSON.stringify(normalized.data);
    if (this.seq >= 26 || this.attempted.has(key)) {
      this.issues.push({
        code: this.seq >= 26 ? "budget" : "duplicate",
        suggestion: "Use available evidence or a different objective.",
      });
      return [];
    }
    this.attempted.add(key);
    return this.call(fields);
  }
  call(query: Record<string, unknown>) {
    return this.execute({
      owner: this.owner,
      nonce: this.nonce,
      seq: this.seq,
      query: { limit: 4, budget: 1600, ...query, scope: this.scope },
    });
  }
  async warm(text: string, signal: AbortSignal) {
    const start = Date.now();
    for await (const r of this.registry.engine.progressive({
      scope: this.scope,
      text,
      mode: "hybrid",
      signal,
      topK: 2,
      timeoutMs: 55000,
      maxNew: 24,
      priority: this.tree.score,
    })) {
      if (this.timing.sparseMs === undefined)
        this.timing.sparseMs = Date.now() - start;
      else {
        this.timing.denseMs = Date.now() - start;
        this.timing.denseFallback = !!r.fallback;
      }
    }
  }
  packet(limit: number) {
    const sources: Record<string, unknown> = {};
    let left = limit;
    // Round robin across calls, giving first choice to corrective searches.
    const batches = this.batches.slice().reverse();
    const priority = new Set(
      Array.from({ length: 12 }, (_, i) =>
        batches.map((batch) => batch[i]),
      ).flat(),
    );
    const covered = new Set<string>();
    const selected = new Set<string>();
    const seen = new Set<string>();
    const linked = new Set(
      this.tree.calls
        .filter((e) => this.issued.has(e.from) && this.issued.has(e.to))
        .slice(0, 2)
        .flatMap((e) => [e.from, e.to]),
    );
    const rank = (id: string) => {
      const c = this.registry.graph.chunks.get(id);
      const e = this.issued.get(id);
      return c && e
        ? this.tree.score(c) +
            (linked.has(id) ? 80 : 0) +
            (e.content.length < c.content.length ? 45 : 0) +
            (/README\.md$/i.test(c.path) ? 65 : 0)
        : -999;
    };
    const ordered = [...priority]
      .filter((id) => this.issued.has(id))
      .sort((a, b) => rank(b) - rank(a));
    for (const pass of [0, 1])
      for (const id of ordered) {
        const original = this.issued.get(id);
        if (!original || selected.has(id)) continue;
        const c = this.registry.graph.chunks.get(id)!;
        if (
          !this.tree.active(c) &&
          this.tree.status.get(c.path) !== "documentation" &&
          pass === 0
        )
          continue;
        if (!pass && seen.has(c.path) && !linked.has(id)) continue;
        let e = original;
        // Keep exact neighboring lines around the most useful observed behavior.
        if (
          !linked.has(id) &&
          original.tokens > 190 &&
          original.end - original.start > 6
        ) {
          const lines = original.content.split("\n");
          const score = (line: string) =>
            objectives.reduce(
              (n, t) =>
                n + (signals[t].test(line) ? (covered.has(t) ? 1 : 3) : 0),
              0,
            );
          const focus = lines.reduce(
            (best, line, i) => (score(line) > score(lines[best]) ? i : best),
            0,
          );
          const first = Math.max(0, focus - 2),
            last = Math.min(lines.length, focus + 5);
          const content = lines.slice(first, last).join("\n");
          if (content.trim() && safe(content))
            e = {
              ...original,
              content,
              start: original.start + first,
              end: original.start + last - 1,
              tokens: tokens(content),
            };
        }
        const topics = objectives.filter((o) => signals[o].test(e.content));
        const key = this.register(e, true);
        if (
          key in sources ||
          Object.values(sources).some(
            (r) =>
              (r as Source).path === e.path && (r as Source).start === e.start,
          )
        )
          continue;
        const row = {
          path: e.path,
          start: e.start,
          end: e.end,
          symbol: c.symbol,
          role: c.role,
          status: this.tree.status.get(c.path),
          module: c.module,
          text: e.content,
        };
        const size = tokens(JSON.stringify(row)) + 10;
        if (size <= left) {
          sources[key] = row;
          selected.add(id);
          seen.add(e.path);
          topics.forEach((t) => covered.add(t));
          left -= size;
        }
      }
    return sources;
  }
  resolve(key: string) {
    const e = this.aliases.get(key);
    if (!e) throw Error("Unknown evidence");
    return e;
  }
}
