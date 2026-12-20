"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import * as F from "@/lib/folders";
import { forgetPersonInPhotos } from "@/lib/people";

export type FolderResult = { error?: string; folderId?: string; token?: string | null };

function refresh() {
  revalidatePath("/admin/galleries/[id]", "page");
  revalidatePath("/g/[slug]", "page");
  revalidatePath("/g/[slug]/i/[itemId]", "page");
  revalidatePath("/f/[token]", "page");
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
  return run(async () => {
    await F.removeFromFolder(folderId, itemIds);
    await forgetPersonInPhotos(folderId, itemIds); // so a person's folder doesn't refill them
  });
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

export async function enableShareLinkAction(folderId: string) {
  return run(async () => ({ token: await F.enableShareLink(folderId) }));
}
export async function regenerateShareLinkAction(folderId: string) {
  return run(async () => ({ token: await F.regenerateShareLink(folderId) }));
}
export async function disableShareLinkAction(folderId: string) {
  return run(async () => { await F.disableShareLink(folderId); return { token: null }; });
}
export async function setSharePasswordAction(folderId: string, password: string) {
  return run(() => F.setSharePassword(folderId, password));
}
