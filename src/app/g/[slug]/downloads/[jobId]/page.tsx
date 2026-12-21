import Link from "next/link";
import { GalleryTheme } from "@/components/GalleryTheme";
import { notFound } from "next/navigation";
import { jobAccess } from "@/lib/job-access";
import { isLinkKey, keyBase } from "@/lib/access";
import { db, schema } from "@/db";
import { eq } from "drizzle-orm";
import { JobProgress } from "./JobProgress";

export const dynamic = "force-dynamic";

export default async function JobPage({ params }: { params: Promise<{ slug: string; jobId: string }> }) {
  const { slug, jobId } = await params;
  const a = await jobAccess(jobId);
  if (!a) notFound();
  if (isLinkKey(slug)) {
    const folder = await db.query.folders.findFirst({ where: eq(schema.folders.shareToken, slug.slice(1)) });
    if (folder?.collectionId !== a.gallery.id) notFound();
  } else if (a.gallery.slug !== slug) notFound();
  const { status, progress, total, expiresAt, error } = a.job;
  return (
    <main>
      <GalleryTheme theme={a.gallery.theme} />
      <p><Link href={keyBase(slug)}>Back to gallery</Link></p>
      <h1>Download: {a.gallery.name}</h1>
      <JobProgress jobId={jobId} initial={{ status, progress, total, expiresAt: expiresAt?.toISOString() ?? null, error }} />
    </main>
  );
}
