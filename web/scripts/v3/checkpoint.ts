import { createHmac, randomBytes } from "node:crypto";
import {
  existsSync,
  readFileSync,
  writeFileSync,
  renameSync,
  lstatSync,
} from "node:fs";
import { join } from "node:path";
import { ledger, type Ledger, budget } from "./model";
import { Failure } from "../../../cli/src/ai/client";
import { Partial } from "./knowledge";
export type Progress = {
  owner: string;
  fingerprint: string;
  scope: string;
  key: string;
  settings: string;
  started: number;
  deadline: number;
  ledger: Ledger;
  actions: unknown[];
  pending: string[];
  phase: string;
  failure?: string;
  timings: Record<string, number>;
};
export function diagnosis(e: unknown) {
  if (e instanceof Failure) return "provider-" + e.category;
  if (e instanceof Partial) return "partial-" + e.message.slice(0, 120);
  if (e instanceof Error) {
    if (e.name === "ZodError") return "schema";
    if (e.name === "AbortError" || e.name === "TimeoutError")
      return "cancelled";
    if (
      /^(?:Context budget|Checkpoint|Unresolved provider|Budget|Completion|Provider budget|Expired|Denied|Invalid range|Unknown evidence)/.test(
        e.message,
      )
    )
      return e.message.slice(0, 100);
    return (
      e.name +
      " " +
      (e.stack
        ?.split("\n")
        .find((l) => l.includes(" at "))
        ?.match(/[\w.-]+\.[jt]s:\d+:\d+/)?.[0] ?? "local")
    );
  }
  return "unknown";
}
export function createProgress(
  binding: Pick<
    Progress,
    "owner" | "fingerprint" | "scope" | "key" | "settings"
  >,
  deadline: number,
): Progress {
  return {
    ...binding,
    started: Date.now(),
    deadline,
    ledger: ledger(),
    actions: [],
    pending: [],
    phase: "start",
    timings: {},
  };
}
export class Journal {
  private secret: Buffer;
  constructor(private base: string) {
    const path = join(base, "local-auth");
    if (!existsSync(path))
      writeFileSync(path, randomBytes(32), { flag: "wx", mode: 0o600 });
    if (!lstatSync(path).isFile()) throw Error("Checkpoint key");
    this.secret = readFileSync(path);
  }
  private sign(body: string) {
    return createHmac("sha256", this.secret).update(body).digest("hex");
  }
  save(path: string, data: unknown) {
    const body = JSON.stringify(data);
    const tmp = path + "." + randomBytes(6).toString("hex");
    writeFileSync(tmp, JSON.stringify({ body, tag: this.sign(body) }), {
      flag: "wx",
      mode: 0o600,
    });
    renameSync(tmp, path);
  }
  read(path: string) {
    const { body, tag } = JSON.parse(readFileSync(path, "utf8"));
    if (tag !== this.sign(body)) throw Error("Checkpoint integrity");
    return JSON.parse(body);
  }
  checkpoint(path: string, p: Progress) {
    const left = p.ledger.usage.reduce(
      (a, u) => ({
        requests: a.requests - 1,
        input: a.input - Math.max(u.estimated, u.actual?.prompt_tokens ?? 0),
        completion: a.completion - u.max,
      }),
      { ...budget },
    );
    this.save(path, { ...p, remaining: left });
  }
  resume(path: string, binding: ReturnType<typeof createProgress>) {
    const p = this.read(path) as Progress;
    if (
      p.deadline <= Date.now() ||
      p.phase === "Completed" ||
      p.actions.length > 26 ||
      p.ledger.usage.length > budget.requests ||
      (["owner", "fingerprint", "scope", "key", "settings"] as const).some(
        (k) => p[k] !== binding[k],
      )
    )
      throw Error("Checkpoint scope or deadline");
    return p;
  }
}
