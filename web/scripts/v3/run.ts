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
import { Investigation, ttl } from "./session";
import { model, Model } from "./model";
import { investigate, Partial } from "./knowledge";
import { approved, author } from "./author";
import { cacheId, restore, snapshot } from "./cache";

const base = resolve(__dirname, "../../../.repodeck-local/v3/stage5");
const controller = new AbortController();
const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(ttl)]);
process.once("SIGINT", () => controller.abort());
const progress = (p: string) => console.log(p);
const json = (v: unknown) => JSON.stringify(v, null, 2);
const save = (dir: string, name: string, value: unknown) =>
  writeFileSync(join(dir, name + ".json"), json(value), { flag: "wx" });
async function main() {
  if (process.env.NODE_ENV === "production") throw Error();
  const [path, mode = "A", file, flag, ...extra] = process.argv.slice(2);
  const variant = z.enum(["A", "B", "C"]).parse(mode);
  if (extra.length || !path || (flag && flag !== "--live")) throw Error();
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
  const session = new Investigation(root, owner, signal, graph);
  const key = cacheId(session, owner);
  const cache = join(base, key + ".json");
  const cached = existsSync(cache);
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
  if (!flag) {
    progress("Preflight only. No provider requests.");
    return;
  }
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw Error();
  const { key: apiKey, freeTier } = settings();
  const auth = {
    key: apiKey,
    model,
    provider: "groq" as const,
    approved: true,
    freeTier,
    signal,
    timeoutMs: 55000,
  };
  assertEligible(auth);
  const io = createInterface({ input: process.stdin, output: process.stdout });
  const phrase =
    "UNBILLED SEND " + variant + " " + session.fingerprint.slice(0, 12);
  try {
    const consent = await io.question(
      "Groq will receive selected source ranges, paths, module and README summaries, settings, derived claims and slides" +
        (variant === "C" ? ", and reviewed abstract patterns" : "") +
        ". Up to 7 requests, 44800 estimated input and 12300 completion tokens. Confirm owner authorization and a free account without billing. Type " +
        phrase +
        " to proceed\n",
      { signal },
    );
    if (consent !== phrase) throw new Error();
  } finally {
    io.close();
  }
  session.check();
  const start = Date.now();
  const dir = join(base, randomUUID());
  mkdirSync(dir, { recursive: true });
  const m = new Model((body, max) => {
    session.check();
    return groq.send(auth, body, max);
  }, signal);
  let status = "Failed";
  try {
    const { knowledge, data } = cached
      ? restore(session, JSON.parse(readFileSync(cache, "utf8")))
      : await investigate(session, m, progress);
    if (!cached) save(base, key, snapshot(session, data));
    save(dir, "knowledge", {
      ...knowledge,
      questions: data.questions,
      findings: data.findings,
      anchors: snapshot(session, data).ranges,
    });
    writeFileSync(
      join(dir, "knowledge.md"),
      [
        "# " + deck.title,
        ...data.findings.map(
          (f) =>
            "## " +
            f.topic +
            " (" +
            f.status +
            ")\n\n" +
            f.text +
            "\n\n" +
            f.support
              .map((a) => {
                const r = session.resolve(a.id);
                return r.path + " L" + r.start + "-" + r.end;
              })
              .join(", "),
        ),
        "## Unresolved",
        ...data.questions,
        "Unknown or incomplete topics include " +
          knowledge.project.unknown.join(", "),
      ].join("\n\n"),
    );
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
      progress,
    );
    const prepared = await prepare(result.deck);
    for (const [name, exporter] of [
      ["pdf", pdf],
      ["pptx", pptx],
    ] as const) {
      const bytes = await (await exporter(prepared)).arrayBuffer();
      session.check();
      writeFileSync(join(dir, "presentation." + name), Buffer.from(bytes));
    }
    save(dir, "document", result.deck);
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
    progress(status);
  } catch (e) {
    status = state(e);
    throw e;
  } finally {
    save(dir, "run", {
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
    console.error(state(e), e instanceof Partial ? e.message : "");
    process.exitCode = 1;
  })
  .finally(() => controller.abort());
