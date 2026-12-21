import { z } from "zod";
export function sameSite(r: Request, origin: string | null) {
  const site = r.headers.get("sec-fetch-site");
  return (
    !!origin &&
    r.headers.get("origin") === origin &&
    (!site || site === "same-origin") &&
    r.headers.get("x-repodeck-request") === "session" &&
    r.headers.get("content-type")?.split(";")[0].trim() === "application/json"
  );
}
const payload = z.strictObject({ idToken: z.string().min(1).max(12000) });
export async function tokenFrom(r: Request) {
  return payload.safeParse(await readJson(r, 16384)).data?.idToken ?? null;
}
export async function readJson(r: Request, limit: number): Promise<unknown> {
  if (!r.body || Number(r.headers.get("content-length")) > limit) return null;
  const reader = r.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0,
    body = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > limit) {
        void reader.cancel().catch(() => {});
        return null;
      }
      body += decoder.decode(value, { stream: true });
    }
    return JSON.parse(body + decoder.decode());
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}
// Process-wide backstop. Forwarded IPs are not trusted.
export function limiter(cap: number, period = 60000) {
  let start = 0,
    count = 0;
  return (now = Date.now()) => {
    if (now - start >= period) {
      start = now;
      count = 0;
    }
    return ++count <= cap;
  };
}
