import "server-only";
import { cookies } from "next/headers";
import { adminAuth } from "@/lib/firebase/admin";
import { readSession, seconds } from "./session";
export const cookieName =
  process.env.NODE_ENV === "production" ? "__Host-repodeck" : "repodeck";
export function sessionCookie(value: string) {
  return {
    name: cookieName,
    value,
    httpOnly: true,
    path: "/",
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax" as const,
    maxAge: value ? seconds : 0,
  };
}
export async function currentSession() {
  return readSession((await cookies()).get(cookieName)?.value, adminAuth);
}
