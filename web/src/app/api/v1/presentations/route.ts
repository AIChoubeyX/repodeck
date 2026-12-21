import { memberPost } from "@/lib/security/post";
import { update } from "@/modules/presentations";
export const POST = memberPost(update);
