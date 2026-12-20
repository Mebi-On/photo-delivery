import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { currentVisitorId } from "./access";
import { isAdmin } from "./auth";

/** A download job is visible to the visitor who started it (or the admin), until the gallery expires. */
export async function jobAccess(jobId: string) {
  const job = await db.query.downloadJobs.findFirst({ where: eq(schema.downloadJobs.id, jobId) });
  if (!job) return null;
  const gallery = await db.query.collections.findFirst({ where: eq(schema.collections.id, job.collectionId) });
  if (!gallery) return null;
  if (await isAdmin()) return { job, gallery };
  if (gallery.expiresAt && gallery.expiresAt.getTime() <= Date.now()) return null;
  if (!job.visitorId || job.visitorId !== (await currentVisitorId(gallery.id))) return null;
  return { job, gallery };
}
