import Link from "next/link";
import { GalleryTheme } from "@/components/GalleryTheme";
import { notFound } from "next/navigation";
import { jobAccess } from "@/lib/job-access";
import { JobProgress } from "./JobProgress";

export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ slug: string; jobId: string }> }) {
  const { slug, jobId } = await params;
  const a = await jobAccess(jobId);
  if (!a || a.gallery.slug !== slug) notFound();
  const { status, progress, total, expiresAt, error } = a.job;
  return (
    <main>
      <GalleryTheme theme={a.gallery.theme} />
      <p><Link href={`/g/${slug}`}>Back to gallery</Link></p>
      <h1>Download: {a.gallery.name}</h1>
      <JobProgress jobId={jobId} initial={{ status, progress, total, expiresAt: expiresAt?.toISOString() ?? null, error }} />
    </main>
  );
}
