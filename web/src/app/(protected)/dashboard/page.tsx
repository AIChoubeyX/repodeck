import { TemplateGallery } from "@/components/dashboard/TemplateGallery";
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
  const { view } = await searchParams;
  const section =
    view === "templates" || view === "draft" || view === "all" ? view : "";
  return (
    <Workspace
      active={section ? "/dashboard?view=" + section : "/dashboard"}
      member={member}
    >
      {section === "templates" ? (
        <>
          <h1>Templates</h1>
          <p style={{ margin: "8px 0 28px" }}>
            Preview the designs available when setting up a presentation.
          </p>
          <TemplateGallery />
        </>
      ) : (
        <Dashboard
          key={section}
          overview={!section}
          initialView={section === "draft" ? "draft" : "all"}
          name={member.name}
          credits={member.credits}
          presentations={await listPresentations()}
        />
      )}
    </Workspace>
  );
}
