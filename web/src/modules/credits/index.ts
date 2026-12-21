import { z } from "zod";
// Reads only. PostgreSQL owns grants and the ledger.
export const balance = z.number().int().nonnegative();
export type Balance = z.infer<typeof balance>;
