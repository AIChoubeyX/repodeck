import "server-only";
import { workspace } from "@/modules/projects";
import { change } from "@/modules/projects/schema";
export async function update(uid: string, input: unknown) {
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
