import "server-only";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { databaseSchema } from "@/lib/config/schema";
let db: SupabaseClient | undefined;
export function database() {
  if (db) return db;
  const parsed = databaseSchema.safeParse({
    url: process.env.SUPABASE_URL,
    key: process.env.SUPABASE_SECRET_KEY,
  });
  if (!parsed.success) throw Error("Database configuration unavailable");
  db = createClient(parsed.data.url, parsed.data.key, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
      detectSessionInUrl: false,
    },
    global: {
      fetch: (input, options) =>
        fetch(input, {
          ...options,
          cache: "no-store",
          signal: AbortSignal.timeout(8000),
        }),
    },
  });
  return db;
}
