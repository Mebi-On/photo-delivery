import { and, eq, inArray, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { MediaItem } from "@/db/schema";
import { sortItems } from "./order";

/** Load the requested items of one collection (ignoring removed ones), in gallery order. */
export async function loadItemsForDownload(collectionId: string, itemIds: string[]): Promise<MediaItem[]> {
  if (!itemIds.length) return [];
  const rows = await db.select().from(schema.mediaItems).where(and(
    eq(schema.mediaItems.collectionId, collectionId),
    inArray(schema.mediaItems.id, itemIds),
    isNull(schema.mediaItems.removedAt),
  ));
  return sortItems(rows);
}
