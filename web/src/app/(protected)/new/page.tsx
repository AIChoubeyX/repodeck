import { requireMember } from "@/modules/users";
import { Workspace } from "@/components/dashboard/Workspace";
import { ConnectGuide } from "@/components/dashboard/ConnectGuide";
export const metadata = { title: "New presentation", robots: { index: false } };
export default async function NewPresentation() {
  const member = await requireMember("/new");
  return (
    <Workspace active="/new" member={member}>
      <ConnectGuide />
    </Workspace>
  );
}
