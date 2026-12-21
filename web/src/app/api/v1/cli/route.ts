import { readJson, limiter } from "@/lib/security/request";
import { reply } from "@/lib/security/post";
import { message } from "@/modules/cli-sessions/protocol";
import { exchange } from "@/modules/cli-sessions";
import { appOrigin } from "@/lib/config/schema";
const allow = limiter(600),
  start = limiter(30);
export async function POST(r: Request) {
  if (
    !appOrigin(process.env.NEXT_PUBLIC_APP_URL) ||
    r.headers.has("origin") ||
    r.headers.has("cookie") ||
    r.headers.get("content-type") !== "application/json"
  )
    return reply(403);
  if (!allow()) return reply(429);
  const m = message.safeParse(await readJson(r, 49152));
  if (!m.success) return reply(400);
  if (m.data.action === "start" && !start()) return reply(429);
  try {
    const result = await exchange(m.data);
    return result ? reply(200, result) : reply(410);
  } catch {
    return reply(503);
  }
}
