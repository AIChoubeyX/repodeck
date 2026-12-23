import { database } from "@/lib/supabase/server";
import { editRequest, applyEdit } from "../presentation-documents/edit";
import { documentSchema } from "../presentation-documents/schema";
import "server-only";
import { workspace } from "@/modules/projects";
import { change } from "@/modules/projects/schema";
export async function update(uid: string, input: unknown) {
  const edit = editRequest.safeParse(input);
  if (edit.success) {
    const { id: pid, revision: expected } = edit.data;
    const db = database();
    const result = await db.rpc("generation_action", {
      op: "read",
      uid,
      pid,
      rid: null,
      payload: null,
    });
    const deck = documentSchema.safeParse(result.data);
    if (result.error || !deck.success || deck.data.revision !== expected)
      return null;
    const doc = applyEdit(deck.data, edit.data);
    const saved = await db.rpc("save_slide_edit", { uid, pid, expected, doc });
    return !saved.error && saved.data === true;
  }
  const r = change.safeParse(input);
  if (!r.success) return null;
  const a = r.data;
  return workspace(
    a.action,
    uid,
    a.id,
    a.action === "save"
      ? a.config
      : a.action === "rename"
        ? { title: a.title }
        : null,
  );
}
