import { createHash } from "node:crypto";
import { z } from "zod";
import { transfer } from "@/modules/projects/schema";
const device = { id: z.uuidv4(), secret: z.string().regex(/^[a-f0-9]{64}$/) };
export const message = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("start"), secret: device.secret }),
  z.strictObject({ action: z.enum(["poll", "cancel"]), ...device }),
  z.strictObject({
    action: z.literal("transfer"),
    ...device,
    payload: transfer,
  }),
]);
export const decision = z.strictObject({
  id: z.uuidv4(),
  approve: z.boolean(),
});
export function digest(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}
