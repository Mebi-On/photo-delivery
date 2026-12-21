import { and, eq, inArray, isNotNull, isNull, or, ne } from "drizzle-orm";
import { db, schema } from "@/db";
import { listFolderRecursive, listSubfolders } from "./drive";
import { planItems, reconcile } from "./sync-plan";
import { after } from "next/server";
import { enqueueThumbs, enqueueSync, enqueuePortfolioSync, workerEnabled } from "./jobs";
import { config } from "./env";
import { slugify, uniqueSlug } from "./slug";

/** Pull the folder listing from Drive and update the stored index. */
export async function syncCollection(collectionId: string): Promise<{ added: number; updated: number; removed: number }> {
  const collection = await db.query.collections.findFirst({ where: eq(schema.collections.id, collectionId) });
  if (!collection) return { added: 0, updated: 0, removed: 0 };
  try {
    const planned = planItems(await listFolderRecursive(collection.driveFolderId));
    const existing = await db.select({
      id: schema.mediaItems.id, itemKey: schema.mediaItems.itemKey, driveFileId: schema.mediaItems.driveFileId,
      modifiedTime: schema.mediaItems.modifiedTime, rawDriveFileId: schema.mediaItems.rawDriveFileId,
      fileName: schema.mediaItems.fileName, removedAt: schema.mediaItems.removedAt, takenAt: schema.mediaItems.takenAt,
    }).from(schema.mediaItems).where(eq(schema.mediaItems.collectionId, collectionId));

    const r = reconcile(existing, planned);
    await db.transaction(async (tx) => {
      for (let i = 0; i < r.inserts.length; i += 500) {
        await tx.insert(schema.mediaItems).values(r.inserts.slice(i, i + 500).map((p) => ({ ...p, collectionId })));
      }
      for (const u of r.updates) {
        await tx.update(schema.mediaItems).set({ ...u.item, removedAt: null }).where(eq(schema.mediaItems.id, u.id));
      }
      // Fill in capture times for photos indexed before they were stored.
      const known = new Map(existing.map((e) => [e.itemKey, e]));
      for (const p of planned) {
        const e = known.get(p.itemKey);
        if (e && p.takenAt && e.takenAt !== p.takenAt && !r.updates.some((u) => u.id === e.id)) {
          await tx.update(schema.mediaItems).set({ takenAt: p.takenAt }).where(eq(schema.mediaItems.id, e.id));
        }
      }
      if (r.removals.length) {
        await tx.update(schema.mediaItems).set({ removedAt: new Date() }).where(inArray(schema.mediaItems.id, r.removals));
      }
      await tx.update(schema.collections).set({ lastSyncedAt: new Date(), syncError: null }).where(eq(schema.collections.id, collectionId));
    });

    // Previews that failed before get another try (e.g. RAW files, now that embedded previews are read).
    await db.update(schema.mediaItems).set({ thumbFor: null, thumbError: null })
      .where(and(eq(schema.mediaItems.collectionId, collectionId), isNotNull(schema.mediaItems.thumbError)));

    // Thumbnails for anything new or changed since they were last made.
    const stale = await db.select({ id: schema.mediaItems.id }).from(schema.mediaItems).where(and(
      eq(schema.mediaItems.collectionId, collectionId),
      isNull(schema.mediaItems.removedAt),
      or(isNull(schema.mediaItems.thumbFor), ne(schema.mediaItems.thumbFor, schema.mediaItems.modifiedTime)),
    ));
    // With a worker, previews are made ahead of time; otherwise on first view.
    if (workerEnabled()) await enqueueThumbs(stale.map((s) => s.id));
    return { added: r.inserts.length, updated: r.updates.length, removed: r.removals.length };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await db.update(schema.collections).set({ syncError: msg.slice(0, 1000), lastSyncedAt: new Date() }).where(eq(schema.collections.id, collectionId));
    throw e;
  }
}

/** Sync now (no worker) or queue it (worker). `wait` makes the no-worker path finish before returning. */
export async function requestSync(collectionId: string) {
  if (workerEnabled()) return enqueueSync(collectionId);
  await syncCollection(collectionId);
}

/** Called when a gallery/album is opened: refresh in the background if the index is old. */
export async function syncIfStale(c: { id: string; lastSyncedAt: Date | null }) {
  if (c.lastSyncedAt && Date.now() - c.lastSyncedAt.getTime() <= config.syncStaleMs) return;
  if (workerEnabled()) {
    await enqueueSync(c.id).catch((e) => console.error("enqueue sync failed", e));
  } else if (!c.lastSyncedAt) {
    await syncCollection(c.id).catch((e) => console.error("sync failed", e)); // first visit: wait so photos show
  } else {
    after(() => syncCollection(c.id).catch((e) => console.error("background sync failed", e))); // after the page is sent
  }
}

export async function requestPortfolioSync() {
  if (workerEnabled()) return enqueuePortfolioSync();
  await syncPortfolio();
}

export const PORTFOLIO_SETTING = "portfolio_folder_id";

/** Each subfolder of the portfolio folder becomes a public album. */
export async function syncPortfolio() {
  const setting = await db.query.settings.findFirst({ where: eq(schema.settings.key, PORTFOLIO_SETTING) });
  if (!setting) return;
  const folders = await listSubfolders(setting.value);
  const albums = await db.select().from(schema.collections).where(eq(schema.collections.type, "ALBUM"));
  const byFolder = new Map(albums.map((a) => [a.driveFolderId, a]));
  const keep = new Set(folders.map((f) => f.id));

  let nextOrder = albums.reduce((m, a) => Math.max(m, a.sortOrder), 0) + 1;
  for (const f of folders) {
    const existing = byFolder.get(f.id);
    if (existing) {
      if (existing.name !== f.name) await db.update(schema.collections).set({ name: f.name }).where(eq(schema.collections.id, existing.id));
      await requestSync(existing.id);
    } else {
      const slug = await uniqueSlug(slugify(f.name));
      const [row] = await db.insert(schema.collections).values({ type: "ALBUM", name: f.name, slug, driveFolderId: f.id, sortOrder: nextOrder++ }).returning();
      await requestSync(row.id);
    }
  }
  const gone = albums.filter((a) => !keep.has(a.driveFolderId)).map((a) => a.id);
  if (gone.length) await db.delete(schema.collections).where(inArray(schema.collections.id, gone));
}
