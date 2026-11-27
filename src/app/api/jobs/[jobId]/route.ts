import { jobAccess } from "@/lib/job-access";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const a = await jobAccess((await params).jobId);
  if (!a) return Response.json({ error: "not found" }, { status: 404 });
  const { status, progress, total, expiresAt, error } = a.job;
  return Response.json({ status, progress, total, expiresAt, error });
}
