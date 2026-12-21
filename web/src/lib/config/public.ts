import { z } from "zod";
const text = z.string().trim().min(1);
export const publicSchema = z.object({
  apiKey: text,
  authDomain: z.string().regex(/^[a-zA-Z0-9.-]+$/),
  projectId: text,
  storageBucket: text,
  messagingSenderId: text,
  appId: text,
});
export function firebaseOptions() {
  const result = publicSchema.safeParse({
    apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY,
    authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN,
    projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID,
    storageBucket: process.env.NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET,
    messagingSenderId: process.env.NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
    appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID,
  });
  if (!result.success) throw Error("Authentication configuration unavailable");
  return result.data;
}
