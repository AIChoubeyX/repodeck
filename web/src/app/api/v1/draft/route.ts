import { currentSession } from "@/modules/auth";
import { appOrigin } from "@/lib/config/schema";
import { sameSite, limiter, readJson } from "@/lib/security/request";
import { reply } from "@/lib/security/post";
import { saveDraft } from "@/modules/presentation-documents/store";
const allow = limiter(240);
export async function POST(req: Request) {
  if (!sameSite(req, appOrigin(process.env.NEXT_PUBLIC_APP_URL)))
    return reply(403);
  if (!allow()) return reply(429);
  const user = await currentSession();
  if (!user) return reply(401);
  try {
    const status = await saveDraft(user.uid, await readJson(req, 410000));
    return reply(status, { ok: status === 200 });
  } catch {
    return reply(503);
  }
}
