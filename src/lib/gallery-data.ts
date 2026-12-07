import { and, eq, isNull, sql, inArray, asc } from "drizzle-orm";
import { db, schema } from "@/db";
import { sortItems } from "./order";
import { isBrowserPlayable } from "./media-types";

export interface ItemView {
  id: string;
  section: string;
  fileName: string;
  kind: "IMAGE" | "HEIC" | "RAW" | "VIDEO";
  hasRaw: boolean;
  playable: boolean;
  hasThumb: boolean;
  thumbError: boolean;
  starCount: number;
  starredByMe: boolean;
  commentCount: number;
  width: number | null;
  height: number | null;
  size: number;
  modifiedTime: string;
  mimeType: string;
  rawFileName: string | null;
  rawSize: number | null;
}

export async function loadGalleryItems(collectionId: string, visitorId: string | null): Promise<ItemView[]> {
  const rows = sortItems(await db.select().from(schema.mediaItems).where(and(eq(schema.mediaItems.collectionId, collectionId), isNull(schema.mediaItems.removedAt))));
  const ids = rows.map((r) => r.id);
  const starCounts = new Map<string, number>();
  const commentCounts = new Map<string, number>();
  const mine = new Set<string>();
  if (ids.length) {
    for (const r of await db.select({ itemId: schema.stars.itemId, n: sql<number>`count(*)::int` }).from(schema.stars).where(inArray(schema.stars.itemId, ids)).groupBy(schema.stars.itemId)) starCounts.set(r.itemId, r.n);
    for (const r of await db.select({ itemId: schema.comments.itemId, n: sql<number>`count(*)::int` }).from(schema.comments).where(inArray(schema.comments.itemId, ids)).groupBy(schema.comments.itemId)) commentCounts.set(r.itemId, r.n);
    if (visitorId) for (const r of await db.select({ itemId: schema.stars.itemId }).from(schema.stars).where(eq(schema.stars.visitorId, visitorId))) mine.add(r.itemId);
  }
  return rows.map((r) => ({
    id: r.id, section: r.section, fileName: r.fileName, kind: r.kind, hasRaw: !!r.rawDriveFileId,
    playable: r.kind === "VIDEO" && isBrowserPlayable(r.fileName),
    hasThumb: !!r.thumbKey, thumbError: !!r.thumbError,
    starCount: starCounts.get(r.id) ?? 0, starredByMe: mine.has(r.id), commentCount: commentCounts.get(r.id) ?? 0,
    width: r.width, height: r.height, size: r.size, modifiedTime: r.modifiedTime, mimeType: r.mimeType,
    rawFileName: r.rawFileName, rawSize: r.rawSize,
  }));
}

export async function loadComments(itemId: string) {
  return db.select({
    id: schema.comments.id, body: schema.comments.body, isAdmin: schema.comments.isAdmin, createdAt: schema.comments.createdAt,
    editedAt: schema.comments.editedAt, visitorId: schema.comments.visitorId, authorName: schema.visitors.name,
  }).from(schema.comments).leftJoin(schema.visitors, eq(schema.comments.visitorId, schema.visitors.id))
    .where(eq(schema.comments.itemId, itemId)).orderBy(asc(schema.comments.createdAt));
}
