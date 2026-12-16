/**
 * Folder logic (no auth here: callers check admin). A folder only stores which
 * photos it points at; the photos themselves are never copied.
 */
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Folder } from "@/db/schema";

export class FolderError extends Error {}

function cleanName(name: string): string {
  const n = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (!n) throw new FolderError("Folder name can't be empty");
  return n;
}

async function assertNameFree(collectionId: string, name: string, exceptId?: string) {
  const clash = await db.select({ id: schema.folders.id }).from(schema.folders)
    .where(and(eq(schema.folders.collectionId, collectionId), sql`lower(${schema.folders.name}) = lower(${name})`));
  if (clash.some((c) => c.id !== exceptId)) throw new FolderError(`A folder called "${name}" already exists`);
}

/** Only photos that belong to this gallery can be added. */
async function itemsInCollection(collectionId: string, itemIds: string[]): Promise<string[]> {
  if (!itemIds.length) return [];
  const rows = await db.select({ id: schema.mediaItems.id }).from(schema.mediaItems)
    .where(and(eq(schema.mediaItems.collectionId, collectionId), inArray(schema.mediaItems.id, itemIds.slice(0, 5000))));
  return rows.map((r) => r.id);
}

export async function getFolder(folderId: string): Promise<Folder | null> {
  return (await db.query.folders.findFirst({ where: eq(schema.folders.id, folderId) })) ?? null;
}

export async function createFolder(collectionId: string, name: string, itemIds: string[] = []): Promise<Folder> {
  const n = cleanName(name);
  await assertNameFree(collectionId, n);
  const [folder] = await db.insert(schema.folders).values({ collectionId, name: n }).returning();
  if (itemIds.length) await addToFolder(folder.id, itemIds);
  return folder;
}

export async function addToFolder(folderId: string, itemIds: string[]): Promise<number> {
  const folder = await getFolder(folderId);
  if (!folder) throw new FolderError("Folder not found");
  const ids = await itemsInCollection(folder.collectionId, itemIds);
  if (!ids.length) return 0;
  await db.insert(schema.folderItems).values(ids.map((itemId) => ({ folderId, itemId }))).onConflictDoNothing();
  return ids.length;
}

export async function removeFromFolder(folderId: string, itemIds: string[]): Promise<void> {
  if (!itemIds.length) return;
  await db.delete(schema.folderItems).where(and(eq(schema.folderItems.folderId, folderId), inArray(schema.folderItems.itemId, itemIds)));
}

export async function renameFolder(folderId: string, name: string): Promise<void> {
  const folder = await getFolder(folderId);
  if (!folder) throw new FolderError("Folder not found");
  const n = cleanName(name);
  await assertNameFree(folder.collectionId, n, folderId);
  await db.update(schema.folders).set({ name: n }).where(eq(schema.folders.id, folderId));
}

export async function setFolderVisibility(folderId: string, visible: boolean): Promise<void> {
  await db.update(schema.folders).set({ visibleToClient: visible }).where(eq(schema.folders.id, folderId));
}

/** Deletes the folder only; its photos stay in the gallery (and in other folders). */
export async function deleteFolder(folderId: string): Promise<void> {
  await db.delete(schema.folders).where(eq(schema.folders.id, folderId));
}

export interface FolderSummary { id: string; name: string; visibleToClient: boolean; itemIds: string[] }

/**
 * Folders of a gallery with the photos currently in Drive. Photos removed from
 * Drive are left out but keep their membership, so they come back if restored.
 */
export async function listFolders(collectionId: string, opts: { clientVisibleOnly?: boolean } = {}): Promise<FolderSummary[]> {
  const fs = await db.select().from(schema.folders)
    .where(and(eq(schema.folders.collectionId, collectionId), opts.clientVisibleOnly ? eq(schema.folders.visibleToClient, true) : undefined))
    .orderBy(asc(schema.folders.createdAt));
  if (!fs.length) return [];
  const rows = await db.select({ folderId: schema.folderItems.folderId, itemId: schema.folderItems.itemId })
    .from(schema.folderItems)
    .innerJoin(schema.mediaItems, eq(schema.folderItems.itemId, schema.mediaItems.id))
    .where(and(inArray(schema.folderItems.folderId, fs.map((f) => f.id)), isNull(schema.mediaItems.removedAt)));
  const byFolder = new Map<string, string[]>(fs.map((f) => [f.id, []]));
  for (const r of rows) byFolder.get(r.folderId)!.push(r.itemId);
  return fs.map((f) => ({ id: f.id, name: f.name, visibleToClient: f.visibleToClient, itemIds: byFolder.get(f.id)! }));
}
