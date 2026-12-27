import { run } from "@/modules/generation";
import { GenerationError } from "@/modules/generation/plan";
import { currentSession } from "@/modules/auth";
import { appOrigin } from "@/lib/config/schema";
import { sameSite, limiter, readJson } from "@/lib/security/request";
import { reply } from "@/lib/security/post";
export const runtime = "nodejs";
const allow = limiter(40);
export async function POST(r: Request) {
  if (!sameSite(r, appOrigin(process.env.NEXT_PUBLIC_APP_URL)))
    return reply(403);
  if (!allow()) return reply(429);
  const i = await currentSession();
  if (!i) return reply(401);
  try {
    await run(i.uid, await readJson(r, 8192), r.signal);
    return reply(200, { ok: true });
  } catch (e) {
    return reply(e instanceof GenerationError ? 400 : 503, {
      ok: false,
      error:
        e instanceof GenerationError
          ? e.message
          : "Could not confirm generation. Refresh to check the saved draft.",
    });
  }
}
