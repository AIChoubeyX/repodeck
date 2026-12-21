import "server-only";
import { database } from "@/lib/supabase/server";
import type { Members } from "./service";
export const members: Members = {
  async initialize(i) {
    const { error } = await database().rpc("initialize_member", {
      p_uid: i.uid,
      p_email: i.email,
      p_name: i.name ?? null,
      p_avatar: i.picture ?? null,
    });
    if (error && /^(PGRST20[25]|42501)$/.test(error.code))
      console.warn("Member database unavailable", error.code);
    if (error) throw Error("Profile setup unavailable");
  },
  async read(uid) {
    const { data, error } = await database()
      .rpc("read_member", { p_uid: uid })
      .single();
    if (error && /^(PGRST20[25]|42501)$/.test(error.code))
      console.warn("Member database unavailable", error.code);
    if (error) throw Error("Profile unavailable");
    return data;
  },
};
