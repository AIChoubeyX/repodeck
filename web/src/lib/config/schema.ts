import { z } from "zod";
export const adminSchema = z
  .object({
    projectId: z.string().trim().min(1),
    publicId: z.string().min(1),
    credentials: z.string().min(1),
  })
  .refine((x) => x.projectId === x.publicId);
export const databaseSchema = z.object({
  url: z.string().regex(/^https:\/\/[a-z0-9-]+\.supabase\.co\/?$/),
  key: z.string().refine((value) => {
    if (/^sb_secret_[\w-]{15,}$/.test(value)) return true;
    try {
      const pieces = value.split(".");
      return (
        pieces.length === 3 &&
        JSON.parse(Buffer.from(pieces[1], "base64url").toString()).role ===
          "service_role"
      );
    } catch {
      return false;
    }
  }),
});
export function appOrigin(value: string | undefined) {
  try {
    const url = new URL(value ?? "");
    if (
      url.origin === value &&
      (url.protocol === "https:" ||
        (url.protocol === "http:" &&
          ["localhost", "127.0.0.1"].includes(url.hostname)))
    )
      return url.origin;
  } catch {}
  return null;
}
