import JobPage from "../../../../g/[slug]/downloads/[jobId]/page";

export const dynamic = "force-dynamic";

export default async function LinkJobPage({ params }: { params: Promise<{ token: string; jobId: string }> }) {
  const { token, jobId } = await params;
  return JobPage({ params: Promise.resolve({ slug: `~${token}`, jobId }) });
}
