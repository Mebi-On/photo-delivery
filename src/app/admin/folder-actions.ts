"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import * as F from "@/lib/folders";

export type FolderResult = { error?: string; folderId?: string };

function refresh() {
  revalidatePath("/admin/galleries/[id]", "page");
  revalidatePath("/g/[slug]", "page");
  revalidatePath("/g/[slug]/i/[itemId]", "page");
}

async function run(fn: () => Promise<FolderResult | void>): Promise<FolderResult> {
  await requireAdmin();
  try {
    const r = (await fn()) ?? {};
    refresh();
    return r;
  } catch (e) {
    if (e instanceof F.FolderError) return { error: e.message };
    throw e;
  }
}

export async function createFolderAction(galleryId: string, name: string, itemIds: string[]) {
  return run(async () => ({ folderId: (await F.createFolder(galleryId, name, itemIds)).id }));
}
export async function addToFolderAction(folderId: string, itemIds: string[]) {
  return run(async () => { await F.addToFolder(folderId, itemIds); });
}
export async function removeFromFolderAction(folderId: string, itemIds: string[]) {
  return run(() => F.removeFromFolder(folderId, itemIds));
}
export async function renameFolderAction(folderId: string, name: string) {
  return run(() => F.renameFolder(folderId, name));
}
export async function setFolderVisibilityAction(folderId: string, visible: boolean) {
  return run(() => F.setFolderVisibility(folderId, visible));
}
export async function deleteFolderAction(folderId: string) {
  return run(() => F.deleteFolder(folderId));
}
