import { and, desc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { sortItems } from "./order";
import { visitorLabels } from "./access-rules";
import { listFolders } from "./folders";

export async function galleryAdminData(id: string) {
  const gallery = await db.query.collections.findFirst({ where: eq(schema.collections.id, id) });
  if (!gallery) return null;
  const items = await db.select().from(schema.mediaItems).where(eq(schema.mediaItems.collectionId, id));
  const itemById = new Map(items.map((i) => [i.id, i]));
  const itemIds = items.map((i) => i.id);

  const comments = itemIds.length ? await db.select({
    id: schema.comments.id, itemId: schema.comments.itemId, body: schema.comments.body, isAdmin: schema.comments.isAdmin,
    readByAdmin: schema.comments.readByAdmin, createdAt: schema.comments.createdAt, visitorId: schema.comments.visitorId, authorEmail: schema.visitors.email,
  }).from(schema.comments).leftJoin(schema.visitors, eq(schema.comments.visitorId, schema.visitors.id))
    .where(inArray(schema.comments.itemId, itemIds)).orderBy(desc(schema.comments.createdAt)) : [];

  const visitorRows = await db.select({
    id: schema.visitors.id, name: schema.visitors.name, email: schema.visitors.email, createdAt: schema.visitors.createdAt, lastSeenAt: schema.visitors.lastSeenAt,
    via: schema.folders.name,
    stars: sql<number>`(select count(*)::int from stars s join media_items m on m.id = s.item_id where s.visitor_id = visitors.id and m.removed_at is null)`,
  }).from(schema.visitors).leftJoin(schema.folders, eq(schema.visitors.viaFolderId, schema.folders.id))
    .where(eq(schema.visitors.collectionId, id)).orderBy(desc(schema.visitors.lastSeenAt));
  const labels = visitorLabels(visitorRows);
  // People who came through a folder's share link: "Guest 3 · via Ada link".
  for (const v of visitorRows) if (v.via) labels.set(v.id, `${labels.get(v.id)} · via ${v.via} link`);
  const visitors = visitorRows.map((v) => ({ ...v, label: labels.get(v.id)! }));
  const commentsLabelled = comments.map((c) => ({ ...c, authorName: c.visitorId ? labels.get(c.visitorId) ?? "Guest" : null }));

  const starRows = itemIds.length ? await db.select({ visitorId: schema.stars.visitorId, itemId: schema.stars.itemId })
    .from(schema.stars).where(inArray(schema.stars.itemId, itemIds)) : [];
  // Stars on photos that were removed from Drive are kept in the database but not shown.
  const starsByVisitor = new Map<string, typeof items>();
  for (const s of starRows) {
    const it = itemById.get(s.itemId);
    if (!it || it.removedAt) continue;
    if (!starsByVisitor.has(s.visitorId)) starsByVisitor.set(s.visitorId, []);
    starsByVisitor.get(s.visitorId)!.push(it);
  }
  for (const [k, v] of starsByVisitor) starsByVisitor.set(k, sortItems(v));

  const downloads = await db.select({
    id: schema.downloadLogs.id, createdAt: schema.downloadLogs.createdAt, format: schema.downloadLogs.format, size: schema.downloadLogs.size,
    mode: schema.downloadLogs.mode, count: sql<number>`cardinality(${schema.downloadLogs.itemIds})`, visitorId: schema.downloadLogs.visitorId, visitorEmail: schema.visitors.email,
  }).from(schema.downloadLogs).leftJoin(schema.visitors, eq(schema.downloadLogs.visitorId, schema.visitors.id))
    .where(eq(schema.downloadLogs.collectionId, id)).orderBy(desc(schema.downloadLogs.createdAt)).limit(500);

  const live = items.filter((i) => !i.removedAt);
  const stats = {
    live: live.length,
    removed: items.length - live.length,
    pendingThumbs: live.filter((i) => i.thumbFor !== i.modifiedTime).length,
    thumbErrors: live.filter((i) => i.thumbError).length,
  };
  // Per-photo view for the admin Photos tab: who starred it, how many comments.
  const nameByVisitor = labels;
  const starrers = new Map<string, string[]>();
  for (const s of starRows) {
    if (itemById.get(s.itemId)?.removedAt) continue;
    if (!starrers.has(s.itemId)) starrers.set(s.itemId, []);
    starrers.get(s.itemId)!.push(nameByVisitor.get(s.visitorId) ?? "?");
  }
  const commentCount = new Map<string, number>();
  const unreadCount = new Map<string, number>();
  for (const c of comments) {
    commentCount.set(c.itemId, (commentCount.get(c.itemId) ?? 0) + 1);
    if (!c.readByAdmin) unreadCount.set(c.itemId, (unreadCount.get(c.itemId) ?? 0) + 1);
  }
  const folders = await listFolders(id);
  const foldersOf = new Map<string, string[]>();
  for (const f of folders) for (const itemId of f.itemIds) foldersOf.set(itemId, [...(foldersOf.get(itemId) ?? []), f.id]);
  const photos = sortItems(items).map((i) => ({
    id: i.id, fileName: i.fileName, section: i.section, kind: i.kind, hasRaw: !!i.rawDriveFileId, removed: !!i.removedAt,
    width: i.width, height: i.height, folders: foldersOf.get(i.id) ?? [],
    thumbError: i.thumbError, starredBy: starrers.get(i.id) ?? [], comments: commentCount.get(i.id) ?? 0, unread: unreadCount.get(i.id) ?? 0,
  }));
  const downloadsLabelled = downloads.map((d) => ({ ...d, visitorName: d.visitorId ? labels.get(d.visitorId) ?? "Guest" : null }));
  return { gallery, itemById, comments: commentsLabelled, visitors, starsByVisitor, downloads: downloadsLabelled, stats, photos, folders };
}

export async function starsCsv(collectionId: string, visitorId?: string | null): Promise<string> {
  const all = await db.select({ id: schema.visitors.id, name: schema.visitors.name, createdAt: schema.visitors.createdAt })
    .from(schema.visitors).where(eq(schema.visitors.collectionId, collectionId));
  const labels = visitorLabels(all);
  const rows = await db.select({
    visitorId: schema.visitors.id, email: schema.visitors.email, section: schema.mediaItems.section,
    fileName: schema.mediaItems.fileName, rawFileName: schema.mediaItems.rawFileName, starredAt: schema.stars.createdAt,
  }).from(schema.stars)
    .innerJoin(schema.visitors, eq(schema.stars.visitorId, schema.visitors.id))
    .innerJoin(schema.mediaItems, eq(schema.stars.itemId, schema.mediaItems.id))
    .where(and(eq(schema.visitors.collectionId, collectionId), isNull(schema.mediaItems.removedAt), visitorId ? eq(schema.visitors.id, visitorId) : undefined));
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const sorted = sortItems(rows).sort((a, b) => (labels.get(a.visitorId) ?? "").localeCompare(labels.get(b.visitorId) ?? ""));
  const lines = [["visitor", "email", "section", "file", "raw file", "starred at"].map(esc).join(",")];
  for (const r of sorted) lines.push([labels.get(r.visitorId), r.email, r.section, r.fileName, r.rawFileName, r.starredAt.toISOString()].map(esc).join(","));
  return lines.join("\n") + "\n";
}


export async function listGalleriesForAdmin() {
  return db.select({
    id: schema.collections.id, name: schema.collections.name, slug: schema.collections.slug,
    expiresAt: schema.collections.expiresAt, syncError: schema.collections.syncError,
    photos: sql<number>`(select count(*)::int from media_items m where m.collection_id = collections.id and m.removed_at is null)`,
    visitors: sql<number>`(select count(*)::int from visitors v where v.collection_id = collections.id)`,
    unread: sql<number>`(select count(*)::int from comments c join media_items m on m.id = c.item_id where m.collection_id = collections.id and not c.read_by_admin)`,
  }).from(schema.collections).where(eq(schema.collections.type, "GALLERY")).orderBy(desc(schema.collections.createdAt));
}
