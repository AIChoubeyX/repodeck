import { z } from "zod";
import { balance, type Balance } from "@/modules/credits";
import type { Identity } from "@/modules/auth/identity";
const row = z.object({
  firebase_uid: z.string(),
  email: z.email(),
  display_name: z.string().nullable(),
  avatar_url: z.url({ protocol: /^https$/ }).nullable(),
  available_credits: balance,
});
export type Member = {
  name: string;
  email: string;
  avatar: string | null;
  credits: Balance | null;
  unavailable: boolean;
};
export interface Members {
  initialize: (identity: Identity) => Promise<void>;
  read: (uid: string) => Promise<unknown>;
}
export async function memberFor(
  identity: Identity,
  repo: Members,
): Promise<Member> {
  try {
    const r = row.parse(await repo.read(identity.uid));
    if (r.firebase_uid !== identity.uid) throw Error();
    return {
      name: r.display_name || r.email.split("@")[0],
      email: r.email,
      avatar: r.avatar_url,
      credits: r.available_credits,
      unavailable: false,
    };
  } catch {
    return {
      name: identity.name || identity.email.split("@")[0],
      email: identity.email,
      avatar: identity.picture ?? null,
      credits: null,
      unavailable: true,
    };
  }
}
