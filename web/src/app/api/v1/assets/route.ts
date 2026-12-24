import { currentSession } from "@/modules/auth";
import { appOrigin } from "@/lib/config/schema";
import { sameSite, limiter, readJson } from "@/lib/security/request";
import { reply } from "@/lib/security/post";
import { asset } from "@/modules/presentation-documents/store";
import { normalize } from "@/modules/presentation-documents/image";
import { z } from "zod";
const allow = limiter(30);
export async function POST(req: Request) {
  if (!sameSite(req, appOrigin(process.env.NEXT_PUBLIC_APP_URL)))
    return reply(403);
  if (!allow()) return reply(429);
  const user = await currentSession();
  if (!user) return reply(401);
  const file = await normalize(await readJson(req, 5600000)).catch(() => null);
  if (!file) return reply(400);
  try {
    const assetId = await asset(user.uid, file.id, null, file.encoded);
    return assetId
      ? reply(200, { assetId, width: file.width, height: file.height })
      : reply(403);
  } catch {
    return reply(503);
  }
}
export async function GET(req: Request) {
  const user = await currentSession();
  if (!user) return reply(401);
  const params = new URL(req.url).searchParams;
  const pid = z.uuid().safeParse(params.get("deck")),
    aid = z.uuid().safeParse(params.get("id"));
  if (!pid.success || !aid.success) return reply(400);
  try {
    const data = await asset(user.uid, pid.data, aid.data, null);
    return data
      ? new Response(new Uint8Array(Buffer.from(data, "base64")), {
          headers: {
            "Content-Type": "image/png",
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
            "Cross-Origin-Resource-Policy": "same-origin",
          },
        })
      : reply(404);
  } catch {
    return reply(503);
  }
}
