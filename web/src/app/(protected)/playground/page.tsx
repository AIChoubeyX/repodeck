import { requireMember } from "@/modules/users";
import { redirect } from "next/navigation";

export default async function PlaygroundPage() {
  await requireMember("/playground");
  redirect("/new");
}
