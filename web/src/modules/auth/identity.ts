import { z } from "zod";
const identity = z.object({
  uid: z.string().min(1).max(128),
  email: z.email().max(320),
  email_verified: z.literal(true),
  firebase: z.object({ sign_in_provider: z.literal("google.com") }),
  auth_time: z.number().int(),
  name: z.string().max(256).optional(),
  picture: z
    .url({ protocol: /^https$/ })
    .max(2048)
    .optional(),
});
export type Identity = z.infer<typeof identity>;
export function verified(value: unknown, recent = false, now = Date.now()) {
  const result = identity.safeParse(value);
  if (!result.success) return null;
  const age = Math.floor(now / 1000) - result.data.auth_time;
  if (age < -30 || (recent && age >= 300)) return null;
  return result.data;
}
