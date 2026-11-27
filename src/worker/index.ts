/**
 * Background worker: Drive sync, thumbnails, large ZIP builds, cleanup.
 * Run with `npm run worker` (a separate process from the web server).
 */
import { eq, and, lt, isNotNull } from "drizzle-orm";
import { PassThrough } from "node:stream";
import { db, schema, pool } from "../db";
import { boss, Q } from "../lib/jobs";
import { syncCollection, syncPortfolio } from "../lib/sync";
import { loadDecodable } from "../lib/sources";
import { makeDerivatives, videoFrame, shutdownTools } from "../lib/media";
import { mediaUrlWithToken } from "../lib/drive";
import { putObject, putStream, deleteObject } from "../lib/storage";
import { planDownload, zipFileName, type Format } from "../lib/download-plan";
import { buildZip } from "../lib/zip";
import { entrySource } from "../lib/entry-source";
import { loadItemsForDownload } from "../lib/load-items";
import { config } from "../lib/env";

async function makeThumbs(itemId: string) {
  const item = await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.id, itemId) });
  if (!item || item.removedAt || item.thumbFor === item.modifiedTime) return;
  try {
    let source: Buffer;
    if (item.kind === "VIDEO") {
      const { url, token } = await mediaUrlWithToken(item.driveFileId);
      source = await videoFrame(url, token);
    } else {
      source = (await loadDecodable(item)).image;
    }
    const d = await makeDerivatives(source);
    const thumbKey = `thumbs/${item.id}.webp`, previewKey = `previews/${item.id}.webp`;
    await Promise.all([putObject(thumbKey, d.thumb, "image/webp"), putObject(previewKey, d.preview, "image/webp")]);
    await db.update(schema.mediaItems).set({
      thumbKey, previewKey, thumbFor: item.modifiedTime, thumbError: null,
      width: item.kind === "VIDEO" ? null : d.width, height: item.kind === "VIDEO" ? null : d.height,
    }).where(eq(schema.mediaItems.id, item.id));
  } catch (e) {
    // Record the failure so we don't retry forever; the UI shows a placeholder.
    await db.update(schema.mediaItems).set({ thumbFor: item.modifiedTime, thumbError: String(e).slice(0, 500) }).where(eq(schema.mediaItems.id, item.id));
    console.error(`[thumbs] ${item.fileName}:`, e);
  }
}

async function buildZipJob(jobId: string) {
  const job = await db.query.downloadJobs.findFirst({ where: eq(schema.downloadJobs.id, jobId) });
  if (!job || job.status === "done") return;
  const gallery = await db.query.collections.findFirst({ where: eq(schema.collections.id, job.collectionId) });
  if (!gallery) return;
  const items = await loadItemsForDownload(job.collectionId, job.itemIds);
  const plan = planDownload(items, job.format as Format);
  const fileName = zipFileName(gallery.name);
  const storageKey = `zips/${job.id}.zip`;
  await db.update(schema.downloadJobs).set({ status: "running", total: plan.entries.length, progress: 0, fileName }).where(eq(schema.downloadJobs.id, jobId));

  let lastWrite = 0;
  try {
    const archive = buildZip(plan.entries, entrySource(new Map(items.map((i) => [i.id, i])), job.size as "full" | "web"), {
      estimatedBytes: plan.estimatedBytes,
      onProgress: (done) => {
        if (Date.now() - lastWrite > 1500 || done === plan.entries.length) {
          lastWrite = Date.now();
          void db.update(schema.downloadJobs).set({ progress: done }).where(eq(schema.downloadJobs.id, jobId));
        }
      },
    });
    const pass = new PassThrough();
    archive.on("error", (e) => pass.destroy(e));
    archive.pipe(pass);
    await putStream(storageKey, pass, "application/zip");
    await db.update(schema.downloadJobs).set({
      status: "done", progress: plan.entries.length, storageKey,
      expiresAt: new Date(Date.now() + config.jobLinkDays * 86400_000),
    }).where(eq(schema.downloadJobs.id, jobId));
  } catch (e) {
    await db.update(schema.downloadJobs).set({ status: "failed", error: String(e).slice(0, 500) }).where(eq(schema.downloadJobs.id, jobId));
    throw e;
  }
}

async function cleanup() {
  const expired = await db.select().from(schema.downloadJobs).where(and(isNotNull(schema.downloadJobs.storageKey), lt(schema.downloadJobs.expiresAt, new Date())));
  for (const j of expired) {
    await deleteObject(j.storageKey!).catch(() => {});
    await db.update(schema.downloadJobs).set({ storageKey: null, status: "expired" }).where(eq(schema.downloadJobs.id, j.id));
  }
}

async function main() {
  const b = await boss();
  await b.work<{ collectionId: string }>(Q.sync, async ([job]) => {
    const r = await syncCollection(job.data.collectionId);
    console.log(`[sync] ${job.data.collectionId}`, r);
  });
  await b.work(Q.portfolio, async () => { await syncPortfolio(); });
  await b.work<{ itemId: string }>(Q.thumbs, { batchSize: 2 }, async (jobs) => {
    await Promise.all(jobs.map((j) => makeThumbs(j.data.itemId)));
  });
  await b.work<{ jobId: string }>(Q.zip, async ([job]) => { await buildZipJob(job.data.jobId); });
  await b.work(Q.cleanup, async () => { await cleanup(); });
  await b.schedule(Q.cleanup, "17 * * * *");
  console.log("worker running");

  const stop = async () => {
    console.log("worker stopping");
    await b.stop({ graceful: true, timeout: 30_000 });
    await shutdownTools();
    await pool.end();
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

main().catch((e) => { console.error(e); process.exit(1); });
