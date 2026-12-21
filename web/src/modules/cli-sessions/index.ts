import "server-only";
import { z } from "zod";
import { currentSession } from "@/modules/auth";
import { database } from "@/lib/supabase/server";
import { decision, message, digest } from "./protocol";
async function device(
  op: string,
  sid: string | null,
  uid: string | null,
  hash: string | null = null,
  payload: unknown = null,
) {
  const { data, error } = await database().rpc("device_action", {
    op,
    sid,
    uid,
    digest: hash,
    payload,
  });
  if (error) throw Error("Connection unavailable");
  return data as unknown;
}
export async function connection(id: string) {
  const i = await currentSession();
  return !!(
    i &&
    z.uuidv4().safeParse(id).success &&
    (await device("check", id, i.uid))
  );
}
export async function decide(uid: string, input: unknown) {
  const r = decision.safeParse(input);
  return r.success
    ? device(r.data.approve ? "approve" : "reject", r.data.id, uid)
    : null;
}
export function exchange(m: z.infer<typeof message>) {
  return device(
    m.action,
    m.action === "start" ? null : m.id,
    null,
    digest(m.secret),
    m.action === "transfer" ? m.payload : null,
  );
}
