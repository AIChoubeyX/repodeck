import { NextResponse } from "next/server";
import { appOrigin } from "@/lib/config/schema";
import { adminAuth } from "@/lib/firebase/admin";
import { limiter, sameSite } from "@/lib/security/request";
import { sessionCookie } from "@/modules/auth";
import { exchange } from "@/modules/auth/session";
import { members } from "@/modules/users/repository";
export const runtime = "nodejs";
const allow = limiter(60);
const origin = () => appOrigin(process.env.NEXT_PUBLIC_APP_URL);
function respond(status: number, value?: string) {
  const response = NextResponse.json(
    { ok: status < 300 },
    { status, headers: { "Cache-Control": "private, no-store" } },
  );
  if (value !== undefined) response.cookies.set(sessionCookie(value));
  return response;
}
export async function POST(r: Request) {
  const result = await exchange(r, {
    origin: origin(),
    allow,
    gateway: adminAuth,
    initialize: members.initialize,
  });
  return respond(result.status, result.cookie);
}
export async function DELETE(r: Request) {
  if (!sameSite(r, origin())) return respond(403);
  return respond(200, "");
}
