import { memberPost } from "@/lib/security/post";
import { decide } from "@/modules/cli-sessions";
export const POST = memberPost(decide);
