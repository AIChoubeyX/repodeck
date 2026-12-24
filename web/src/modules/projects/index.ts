import { slide, documentSchema } from "@/modules/presentation-documents/schema";
import "server-only";
import { z } from "zod";
import { currentSession } from "@/modules/auth";
import { database } from "@/lib/supabase/server";
import { presentation, project } from "./schema";
export async function workspace(
  op: string,
  uid: string,
  target: string | null = null,
  payload: unknown = null,
) {
  const { data, error } = await database().rpc("workspace_action", {
    op,
    uid,
    target,
    payload,
  });
  if (error) throw Error("Workspace unavailable");
  return data as unknown;
}
export async function listPresentations() {
  const i = await currentSession();
  if (!i) return null;
  try {
    const items = z
      .array(z.object({ presentation }))
      .parse(await workspace("list", i.uid))
      .map((r) => r.presentation);
    if (!items.some((p) => p.status === "draft")) return items;
    const { data } = await database().rpc("draft_covers", { uid: i.uid });
    const covers = z
      .array(z.object({ pid: z.uuid(), cover: slide }))
      .safeParse(data);
    const byId = new Map(covers.data?.map((row) => [row.pid, row.cover]));
    return items.map((p) => ({ ...p, cover: byId.get(p.id) }));
  } catch {
    return null;
  }
}
export async function getProject(id: string) {
  const i = await currentSession();
  if (!i || !z.uuid().safeParse(id).success) return null;
  const [row] = z
    .array(z.object({ presentation, project }))
    .parse(await workspace("get", i.uid, id));
  if (!row || row.project.id !== id || row.presentation.projectId !== id)
    return null;
  if (row.presentation.status === "configuration")
    return { ...row, document: null };
  const { data, error } = await database().rpc("generation_action", {
    op: "read",
    uid: i.uid,
    pid: row.presentation.id,
    rid: null,
    payload: null,
  });
  const doc = documentSchema.safeParse(data);
  if (
    error ||
    !doc.success ||
    doc.data.id !== row.presentation.id ||
    doc.data.projectId !== id
  )
    throw Error("Draft unavailable");
  return { ...row, document: doc.data };
}
