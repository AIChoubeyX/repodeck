import { requireMember } from "@/modules/users";
import { Workspace, Account } from "@/components/dashboard/Workspace";

export const metadata = { title: "Account", robots: { index: false } };
export const runtime = "nodejs";

export default async function AccountPage() {
  const member = await requireMember("/account");
  return (
    <Workspace active="/account" member={member}>
      <Account member={member} />
    </Workspace>
  );
}
