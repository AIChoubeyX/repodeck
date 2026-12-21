import "server-only";
import { currentSession } from "@/modules/auth";
import { safeDestination } from "@/lib/security/redirect";
import { redirect } from "next/navigation";
import { members } from "./repository";
import { memberFor } from "./service";
export type { Member } from "./service";
export async function requireMember(path: string) {
  const identity = await currentSession();
  if (!identity)
    redirect("/login?next=" + encodeURIComponent(safeDestination(path)));
  return memberFor(identity, members);
}
