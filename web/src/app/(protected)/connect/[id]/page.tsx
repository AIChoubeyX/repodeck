import { requireMember } from "@/modules/users";
import { connection } from "@/modules/cli-sessions";
import { ConfirmTerminal } from "@/components/dashboard/ConfirmTerminal";
import { z } from "zod";

export const metadata = { title: "Connect terminal", robots: { index: false } };

export default async function ConnectPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const member = await requireMember("/connect/" + encodeURIComponent(id));
  const pending = z.uuid().safeParse(id).success && (await connection(id));
  return (
    <ConfirmTerminal
      id={id}
      name={member.name}
      email={member.email}
      pending={pending}
    />
  );
}
