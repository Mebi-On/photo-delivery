import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getGalleryContext } from "./access";

/** A download job is visible to the visitor who started it (or the admin). */
export async function jobAccess(jobId: string) {
  const job = await db.query.downloadJobs.findFirst({ where: eq(schema.downloadJobs.id, jobId) });
  if (!job) return null;
  const gallery = await db.query.collections.findFirst({ where: eq(schema.collections.id, job.collectionId) });
  if (!gallery) return null;
  const ctx = await getGalleryContext(gallery.slug);
  if (ctx.state !== "ok") return null;
  if (!ctx.admin && job.visitorId !== (ctx.visitor?.id ?? null)) return null;
  return { job, gallery };
}
