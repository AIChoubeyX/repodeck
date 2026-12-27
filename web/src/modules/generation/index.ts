import "server-only";
import { database } from "@/lib/supabase/server";
import { limiter } from "@/lib/security/request";
import { send } from "../../../../cli/src/ai/client";
import { small, large } from "../../../../cli/src/ai/policy";
import { generate, input, type Writer } from "./service";
import { GenerationError } from "./plan";
import { maxOutput } from "./narrative";
import { Failure } from "../../../../cli/src/ai/client";
const minute = limiter(3),
  day = limiter(12, 86400000);
let active = 0,
  cooldown = 0;
export function aiAvailable() {
  return (
    process.env.REPODECK_SLIDE_AI === "true" &&
    process.env.GROQ_FREE_ONLY === "true" &&
    !!process.env.GROQ_API_KEY?.trim()
  );
}
const write: Writer = async (body, count, options) => {
  if (!aiAvailable() || Date.now() < cooldown || !minute() || !day())
    throw new GenerationError(
      "AI is disabled or at its quota. Retry later or choose deterministic generation.",
    );
  try {
    const r = await send(
      {
        key: process.env.GROQ_API_KEY!,
        approved: true,
        freeTier: true,
        provider: "groq",
        model: count > 8 ? large : small,
        timeoutMs: 20000,
        signal: options?.signal,
      },
      body,
      options?.max ?? maxOutput,
    );
    if (r.finishReason !== "stop") throw Error();
    return r.text;
  } catch (e) {
    if (e instanceof Failure && e.delay !== undefined)
      cooldown = Date.now() + Math.max(e.delay, 60000);
    if (e instanceof Failure && e.category === "quota")
      throw new GenerationError("Free provider quota exhausted. Retry later.");
    throw e;
  }
};
export async function run(uid: string, raw: unknown, signal?: AbortSignal) {
  const r = input.safeParse(raw);
  if (!r.success)
    throw new GenerationError(
      "Review the findings, select a free design and confirm your settings.",
    );
  if (r.data.mode === "ai" && !aiAvailable())
    throw new GenerationError(
      "AI is disabled. Select deterministic generation to continue.",
    );
  if (active >= 2)
    throw new GenerationError(
      "Generation capacity reached. Try again shortly.",
    );
  active++;
  try {
    await generate(
      r.data,
      async (op, payload = null) => {
        const { data, error } = await database().rpc("generation_action", {
          op,
          uid,
          pid: r.data.id,
          rid: r.data.requestId,
          payload,
        });
        if (error) throw Error("Generation storage unavailable");
        return data;
      },
      write,
      uid,
      signal,
    );
  } finally {
    active--;
  }
}
