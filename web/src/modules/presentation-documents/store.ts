import "server-only";
import { database } from "@/lib/supabase/server";
import { documentSchema } from "./schema";
import { snapshot, merge } from "./save";
export async function owned(uid: string, pid: string) {
  const { data, error } = await database().rpc("generation_action", {
    op: "read",
    uid,
    pid,
    rid: null,
    payload: null,
  });
  if (error) throw Error();
  return data ? documentSchema.parse(data) : null;
}
export async function saveDraft(uid: string, raw: unknown) {
  const input = snapshot.safeParse(raw);
  if (!input.success) return 400;
  const { id: pid, revision: expected } = input.data;
  const current = await owned(uid, pid);
  if (!current) return 404;
  const doc = merge(current, input.data);
  if (!doc) return 409;
  const { data, error } = await database().rpc("save_slide_edit", {
    uid,
    pid,
    expected,
    doc,
  });
  if (error) throw Error();
  return data ? 200 : 409;
}
export async function asset(
  uid: string,
  pid: string,
  aid: string | null,
  encoded: string | null,
) {
  const { data, error } = await database().rpc("slide_asset", {
    uid,
    pid,
    aid,
    encoded,
  });
  if (error) throw Error();
  return data as string | null;
}
