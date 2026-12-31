import { randomUUID } from "node:crypto";
import { realpathSync } from "node:fs";
import { z } from "zod";
import { RepositoryIndex } from "../../../cli/src/retrieval";
import { EvidenceGraph } from "../../../cli/src/graph";
import { Registry, request, response } from "../../../cli/src/tools";
import { digest } from "../../../cli/src/chunks";
import { suspect } from "../../../cli/src/semantic";
import { tokens } from "../../../cli/src/ai/prompts";

export const ttl = 15 * 60_000;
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
  ) {
    if (
      /(?:^|\/)(?:\.repodeck-local|references\/presentations)(?:\/|$)/i.test(
        realpathSync(root).replaceAll("\\", "/"),
      )
    )
      throw Error("Private directory");
    const i = new RepositoryIndex(root);
    i.refresh();
    const g = new EvidenceGraph(i);
    this.registry = new Registry(g);
    this.fingerprint = digest(i.scope + [...g.chunks.keys()].join(""));
    const chunks = [...g.chunks.values()].filter(
      (c) => safe(c.path + " " + c.content) && c.path.length <= 180,
    );
    if (!chunks.length) throw Error("No shareable source");
    const modules = new Map<string, Set<string>>();
    for (const c of chunks) {
      if (!modules.has(c.module)) modules.set(c.module, new Set());
      modules.get(c.module)!.add(c.role);
    }
    this.overview = {
      languages: [...new Set(chunks.map((c) => c.language))].slice(0, 15),
      modules: [...modules]
        .slice(0, 24)
        .map(([name, roles]) => [name, ...roles].join(" ").slice(0, 90)),
      entries: [
        ...new Set(
          chunks
            .filter((c) =>
              /(?:^|\/)(?:main|index|server|app|cli|page|route)\.|entry/i.test(
                c.path + " " + c.role,
              ),
            )
            .map((c) => c.path),
        ),
      ].slice(0, 12),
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
      seq >= 10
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
    const r = response.parse(await this.registry.execute(q, this.signal));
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
    for (const row of rows) this.issued.set(row.id, row);
    this.batches.push(rows.map((r) => r.id));
    this.history.push({
      tool: q.tool,
      mode: r.mode,
      fallback: !!r.fallback,
      ms: Date.now() - start,
      hits: rows.length,
    });
    return rows;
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
    const keys = [...this.issued.keys()];
    const priority = new Set(
      Array.from({ length: 12 }, (_, i) =>
        batches.map((batch) => batch[i]),
      ).flat(),
    );
    for (const id of priority) {
      const e = this.issued.get(id);
      if (!e) continue;
      const i = keys.indexOf(id);
      const c = this.registry.graph.chunks.get(e.id)!;
      const row = {
        path: e.path,
        start: e.start,
        end: e.end,
        symbol: c.symbol,
        role: c.role,
        text: e.content,
      };
      const size = tokens(JSON.stringify(row)) + 10;
      if (size <= left) {
        sources["E" + i] = row;
        left -= size;
      }
    }
    return sources;
  }
  resolve(key: string) {
    const e = [...this.issued.values()][Number(key.slice(1))];
    if (!/^E(?:0|[1-9]\d*)$/.test(key) || !e) throw Error("Unknown evidence");
    return e;
  }
}
