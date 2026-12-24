import { requireMember } from "@/modules/users";
import { getProject } from "@/modules/projects";
import { Workspace } from "@/components/dashboard/Workspace";
import { ProjectSetup } from "@/components/dashboard/ProjectSetup";
import { aiAvailable } from "@/modules/generation";
import { DraftViewer } from "@/components/dashboard/DraftViewer";
import Link from "next/link";

export const metadata = { title: "Playground", robots: { index: false } };

export default async function PlaygroundPage({
  params,
}: {
  params: Promise<{ projectId: string }>;
}) {
  const { projectId } = await params;
  const member = await requireMember(
    "/playground/" + encodeURIComponent(projectId),
  );
  const data = await getProject(projectId);
  return (
    <Workspace editor={!!data?.document} active="/playground" member={member}>
      {data ? (
        data.document ? (
          <DraftViewer
            key={data.document.id}
            deck={data.document}
            repository={data.project.name}
            title={data.presentation.title}
          />
        ) : (
          <ProjectSetup
            key={data.project.id}
            project={data.project}
            presentation={data.presentation}
            credits={member.credits}
            aiAvailable={aiAvailable()}
          />
        )
      ) : (
        <section>
          <h1 className="text-2xl font-semibold">Project unavailable</h1>
          <p className="my-5">
            This workspace has no project at that address. Run{" "}
            <code>repodeck init</code> inside your repository to connect it.
          </p>
          <Link href="/new" className="rd-btn rd-primary">
            Connect a repository
          </Link>
        </section>
      )}
    </Workspace>
  );
}
