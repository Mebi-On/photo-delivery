import { jobAccess } from "@/lib/job-access";
import { getObject } from "@/lib/storage";
import { attachment } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(_req: Request, { params }: { params: Promise<{ jobId: string }> }) {
  const a = await jobAccess((await params).jobId);
  if (!a || a.job.status !== "done" || !a.job.storageKey) return new Response("Not available", { status: 404 });
  if (a.job.expiresAt && a.job.expiresAt < new Date()) return new Response("This download link has expired", { status: 410 });
  const obj = await getObject(a.job.storageKey);
  return new Response(obj.body, { headers: {
    "Content-Type": "application/zip",
    ...(obj.length ? { "Content-Length": String(obj.length) } : {}),
    "Content-Disposition": attachment(a.job.fileName ?? "download.zip"),
  } });
}
