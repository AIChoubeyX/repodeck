import "server-only";
import { currentSession } from "@/modules/auth";
import { appOrigin } from "@/lib/config/schema";
import { sameSite, readJson, limiter } from "./request";
export function reply(status: number, data: unknown = { ok: false }) {
  return Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}
export function memberPost(
  action: (uid: string, input: unknown) => Promise<unknown>,
) {
  const allow = limiter(120);
  return async (r: Request) => {
    if (!sameSite(r, appOrigin(process.env.NEXT_PUBLIC_APP_URL)))
      return reply(403);
    if (!allow()) return reply(429);
    const i = await currentSession();
    if (!i) return reply(401);
    try {
      return (await action(i.uid, await readJson(r, 8192)))
        ? reply(200, { ok: true })
        : reply(400);
    } catch {
      return reply(503);
    }
  };
}
