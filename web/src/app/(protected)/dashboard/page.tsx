import { requireMember } from "@/modules/users";
import { listPresentations } from "@/modules/projects";
import { Workspace } from "@/components/dashboard/Workspace";
import { Dashboard } from "@/components/dashboard/Dashboard";
export const metadata = { title: "Dashboard", robots: { index: false } };
export const runtime = "nodejs";
export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string | string[] }>;
}) {
  const member = await requireMember("/dashboard");
  const presentations = await listPresentations();
  const view = (await searchParams).view === "draft" ? "draft" : "all";
  return (
    <Workspace active="/dashboard" member={member}>
      <Dashboard
        key={view}
        initialView={view}
        name={member.name}
        credits={member.credits}
        presentations={presentations}
      />
    </Workspace>
  );
}
