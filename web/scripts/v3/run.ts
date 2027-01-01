import { randomUUID } from "node:crypto";
import { userInfo } from "node:os";
import { resolve, join } from "node:path";
import { createInterface } from "node:readline/promises";
import {
  mkdirSync,
  readFileSync,
  existsSync,
  writeFileSync,
  realpathSync,
} from "node:fs";
import { z } from "zod";
import { config } from "@/modules/projects/schema";
import { prepare } from "@/modules/export/layout";
import { pdf } from "@/modules/export/pdf";
import { pptx } from "@/modules/export/pptx";
import { settings, Failure } from "../../../cli/src/ai/client";
import { assertEligible } from "../../../cli/src/ai/policy";
import { groq } from "../../../cli/src/ai/providers";
import { digest } from "../../../cli/src/chunks";
import { PresentationIndex } from "../../../cli/src/references/search";
import { Investigation, ttl, safe } from "./session";
import { model, Model, limits, budget } from "./model";
import { investigate, Partial, report } from "./knowledge";
import { Journal, diagnosis, createProgress } from "./checkpoint";
import { approved, author } from "./author";
import { cacheId, restore, snapshot } from "./cache";

const base = resolve(__dirname, "../../../.repodeck-local/v3/stage5b");
const launch = Date.now();
const application = (path: string, dir: boolean) => {
  if (
    /(^|\/)(?:\.|node_modules|dist\b|build\b|tests?\b|benchmarks?\b|fixtures?\b|coverage\b)|(?:\.test|\.spec)\.|(?:answer|checklist|benchmark|evaluation|credential|\.config\.)/i.test(
      path,
    )
  )
    return false;
  const trees = ["cli/src", "web/src", "web/scripts/v3", "supabase/migrations"];
  if (/^(?:web|cli)\/package\.json$/.test(path)) return true;
  return (
    (dir && trees.some((t) => t === path || t.startsWith(path + "/"))) ||
    trees.some(
      (t) =>
        path.startsWith(t + "/") &&
        (dir || /\.(tsx?|jsx?|sql|css|md)$/.test(path)),
    ) ||
    /^(?:(?:web|cli)\/)?README\.md$/i.test(path)
  );
};
const controller = new AbortController();
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(ttl)]);
process.once("SIGINT", () => controller.abort());
const progress = (p: string) => console.log(p);
const json = (v: unknown) => JSON.stringify(v, null, 2);
const save = (dir: string, name: string, value: unknown) =>
  writeFileSync(join(dir, name + ".json"), json(value), { mode: 0o600 });
async function main() {
  if (process.env.NODE_ENV === "production") throw Error();
  const [path, mode = "A", file, flag, ...extra] = process.argv.slice(2);
  const variant = z.enum(["A", "B", "C"]).parse(mode);
  if (extra.length > 1 || !path || (flag && flag !== "--live")) throw Error();
  const resume = extra.length ? z.uuid().parse(extra[0]) : undefined;
  mkdirSync(base, { recursive: true });
  const root = realpathSync(path);
  const owner = digest(JSON.stringify(userInfo()));
  const { audience, graph, deck } = z
    .strictObject({
      audience: z.enum(["technical", "general", "judges"]),
      graph: z.boolean(),
      deck: config,
    })
    .parse(JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, "")));
  progress("Indexing repository");
  const full =
    root.toLowerCase() ===
    realpathSync(resolve(__dirname, "../../..")).toLowerCase();

  const session = new Investigation(
    root,
    owner,
    signal,
    graph,
    full ? application : undefined,
    join(base, "vectors"),
  );
  const key = cacheId(session, owner);
  const cache = join(base, key + ".json");
  const cached = !resume && existsSync(cache);
  if (variant === "C") approved(PresentationIndex.open());
  if (variant !== "A" && !cached) throw new Partial("Requires A knowledge");
  console.log({
    root,
    variant,
    model,
    deck,
    audience,
    graph,
    cached,
    fingerprint: session.fingerprint,
    chunks: session.registry.graph.chunks.size,
  });
  const { key: apiKey, freeTier } = settings();
  const rates = { requestsPerDay: 0, tokensPerMinute: 0 };
  const auth = {
    onLimits: (requests: string | null, tokens: string | null) => {
      rates.requestsPerDay = Number(requests);
      rates.tokensPerMinute = Number(tokens);
    },
    key: apiKey,
    model,
    provider: "groq" as const,
    approved: true,
    freeTier,
    signal,
    timeoutMs: 55000,
  };
  assertEligible(auth);
  if (full) {
    const paths = [
      ...new Set(
        [...session.registry.graph.chunks.values()].map((c) => c.path),
      ),
    ];
    console.log({
      files: paths.length,
      partial: session.scan.partial,
      readme: !!session.overview.readme,
      groups: Object.fromEntries(
        ["cli/src", "web/src", "web/scripts/v3", "supabase"].map((p) => [
          p,
          paths.filter((x) => x.startsWith(p)).length,
        ]),
      ),
      keyConfigured: !!apiKey,
      freeTier,
    });
    if (
      session.scan.partial.length ||
      paths.some((p) => !application(p, false)) ||
      !["cli/src/", "web/src/"].every((prefix) =>
        paths.some((p) => p.startsWith(prefix)),
      ) ||
      !safe(JSON.stringify(deck))
    )
      throw new Partial("Scope check failed");
  }
  if (!flag) {
    globalThis.fetch = async () => {
      throw Error("Offline");
    };
    const rows = await session.call({
      tool: "get_repository_overview",
      limit: 3,
      budget: 900,
    });
    if (
      !rows.length ||
      Object.values(limits).reduce((x, y) => x + y) +
        Math.max(...Object.values(limits)) >
        budget.completion
    )
      throw new Partial("Preflight failed");
    console.log({
      overviewPaths: rows.map((r) => r.path),
      budget,
      limits,
    });
    progress("Preflight only. No provider requests.");
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error();
  const io = createInterface({ input: process.stdin, output: process.stdout });
  const phrase =
    "UNBILLED SEND " +
    variant +
    " " +
    session.fingerprint.slice(0, 12) +
    (resume ? " RESUME " + resume : "");
  try {
    const consent = await io.question(
      "Groq will receive selected source ranges, paths, module and README summaries, settings, derived claims and slides" +
        (variant === "C" ? ", and reviewed abstract patterns" : "") +
        ". Up to 9 requests, 57600 estimated input and 16500 completion tokens including recovery. Confirm owner authorization and a free account without billing. Type " +
        phrase +
        " to proceed\n",
      { signal },
    );
    if (consent !== phrase) throw new Error();
  } finally {
    io.close();
  }
  session.check();
  const dir = join(base, resume ?? randomUUID());
  if (!resume) mkdirSync(dir);
  const journal = new Journal(base);
  const filePath = join(dir, "checkpoint.json");
  const initial = createProgress(
    {
      owner,
      scope: session.scope,
      fingerprint: session.fingerprint,
      key,
      settings: digest(json([variant, deck, audience, graph, model])),
    },
    launch + ttl,
  );
  const run = resume ? journal.resume(filePath, initial) : initial;
  const start = run.started;
  const remaining = run.deadline - Date.now();
  if (remaining <= 0) throw Error("Expired");
  auth.signal = AbortSignal.any([signal, AbortSignal.timeout(remaining)]);
  session.replay = run.actions;
  const persist = () => {
    if (session.actions.length >= run.actions.length)
      run.actions = session.actions;
    run.pending = [...session.pending];
    journal.checkpoint(filePath, run);
  };
  session.checkpoint = persist;
  console.log("Run directory", dir);
  let mark = Date.now();
  const update = (name: string) => {
    run.timings[run.phase] = (run.timings[run.phase] ?? 0) + Date.now() - mark;
    mark = Date.now();
    run.phase = name;
    progress(name);
    persist();
  };
  const m = new Model(
    (body, max) => {
      session.check();
      if (
        (rates.tokensPerMinute && rates.tokensPerMinute < 7700) ||
        session.actions.length < session.replay.length
      )
        throw Error("Checkpoint or quota mismatch");
      return groq.send(auth, body, max);
    },
    auth.signal,
    undefined,
    run.ledger,
    persist,
  );
  let status = "Failed";
  try {
    persist();
    const { knowledge, data } = cached
      ? restore(session, journal.read(cache))
      : await investigate(session, m, update);
    if (!cached) journal.save(cache, snapshot(session, data));
    const summary = report(session, knowledge, data);
    save(dir, "knowledge", {
      ...knowledge,
      questions: summary.questions,
      matrix: summary.matrix,
      structure: session.overview,
      findings: data.findings,
      anchors: snapshot(session, data).ranges,
    });
    writeFileSync(join(dir, "knowledge.md"), summary.markdown);
    const authorStart = Date.now();
    const result = await author(
      session,
      m,
      knowledge,
      deck,
      {
        ...deck,
        audience,
        category: data.category,
        purpose:
          deck.purpose === "Research project"
            ? "research"
            : deck.purpose === "Product demonstration"
              ? "pitch"
              : "technical",
      },
      variant,
      update,
    );
    update("Rendering exports");
    const prepared = await prepare(result.deck);
    for (const [name, exporter] of [
      ["pdf", pdf],
      ["pptx", pptx],
    ] as const) {
      const bytes = await (await exporter(prepared)).arrayBuffer();
      session.check();
      writeFileSync(join(dir, "presentation." + name), Buffer.from(bytes));
    }
    save(dir, "presentation", result.deck);
    save(dir, "authoring", {
      ...result.result,
      patterns: result.patterns,
      authorMs: Date.now() - authorStart,
    });
    save(dir, "human-review", {
      purpose20: null,
      capabilities15: null,
      architecture15: null,
      workflows15: null,
      grounding15: null,
      narrative10: null,
      visual10: null,
      technicalDepth: null,
      density: null,
      contamination: null,
      criticalFailures: null,
      accepted: null,
    });
    status = "Completed";
    update(status);
  } catch (e) {
    status = state(e);
    run.failure = diagnosis(e);
    persist();
    throw e;
  } finally {
    save(dir, "investigation-trace", {
      fingerprint: session.fingerprint,
      files: session.scan.files.length,
      chunks: session.scan.chunks,
      actions: session.actions,
      issues: session.issues,
      objectives: run.pending,
      timing: session.timing,
    });
    save(dir, "usage", {
      rates,
      status,
      key,
      variant,
      model,
      audience,
      deck,
      graph,
      cached,
      ms: Date.now() - start,
      timing: session.timing,
      tools: session.history,
      failure: run.failure,
      timings: run.timings,
      indexMs: session.scan.ms,
      graphMs: session.registry.graph.ms,
      cacheProfile: session.registry.engine.disk?.profile,
      usage: m.usage,
    });
    console.log(dir);
  }
}
function state(e: unknown) {
  return signal.aborted
    ? "Cancelled"
    : e instanceof Partial
      ? "Partial"
      : e instanceof Failure
        ? e.category === "quota"
          ? "Rate limited, retry later"
          : "Failed (" + e.category + ")"
        : "Failed";
}
main()
  .catch((e) => {
    console.error(state(e), diagnosis(e));
    process.exitCode = 1;
  })
  .finally(() => controller.abort());
