import "server-only";
import { readFileSync } from "node:fs";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { adminSchema } from "@/lib/config/schema";
import { firebaseOptions } from "@/lib/config/public";
export function adminAuth() {
  const current = getApps().find((a) => a.name === "repodeck");
  if (current) return getAuth(current);
  const parsed = adminSchema.safeParse({
    projectId: process.env.FIREBASE_PROJECT_ID,
    publicId: firebaseOptions().projectId,
    credentials: process.env.GOOGLE_APPLICATION_CREDENTIALS,
  });
  if (!parsed.success) throw Error("Authentication configuration unavailable");
  try {
    const { credentials, projectId } = parsed.data;
    const json = JSON.parse(readFileSync(credentials, "utf8"));
    if (json.type !== "service_account" || json.project_id !== projectId)
      throw Error();
    return getAuth(
      initializeApp({ projectId, credential: cert(json) }, "repodeck"),
    );
  } catch {
    throw Error("Authentication configuration unavailable");
  }
}
