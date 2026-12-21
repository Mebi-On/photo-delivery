"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/auth";
import { FolderError } from "@/lib/folders";
import * as P from "@/lib/people";

export type PeopleResult = { error?: string; created?: number };

function refresh() {
  revalidatePath("/admin/galleries/[id]", "page");
  revalidatePath("/g/[slug]", "page");
}

async function run(fn: () => Promise<PeopleResult | void>): Promise<PeopleResult> {
  await requireAdmin();
  try {
    const r = (await fn()) ?? {};
    refresh();
    return r;
  } catch (e) {
    if (e instanceof FolderError) return { error: e.message };
    throw e;
  }
}

/** Photos the browser still needs to scan. */
export async function pendingScanAction(galleryId: string): Promise<string[]> {
  await requireAdmin();
  return (await P.pendingScan(galleryId)).map((r) => r.id);
}

/** Save a few scanned photos at a time (no page refresh: the scan is still running). */
export async function saveScansAction(galleryId: string, scans: { itemId: string; faces: P.ScannedFace[] }[]): Promise<void> {
  await requireAdmin();
  for (const s of scans.slice(0, 20)) await P.saveScan(galleryId, s.itemId, s.faces);
}

export async function regroupAction(galleryId: string, threshold: number) {
  const t = Math.min(P.STRICTNESS.loose, Math.max(P.STRICTNESS.strict, Number(threshold) || P.STRICTNESS.default));
  return run(() => P.regroup(galleryId, t));
}
export async function renamePersonAction(personId: string, name: string) {
  return run(() => P.renamePerson(personId, name));
}
export async function mergePeopleAction(sourceId: string, targetId: string) {
  return run(() => P.mergePeople(sourceId, targetId));
}
export async function removeFaceAction(faceId: string) {
  return run(() => P.removeFace(faceId));
}
export async function setSkippedAction(personId: string, skipped: boolean) {
  return run(() => P.setSkipped(personId, skipped));
}
export async function createPeopleFoldersAction(galleryId: string, minPhotos: number) {
  return run(async () => P.createPeopleFolders(galleryId, minPhotos <= 1 ? 1 : P.MIN_PHOTOS_DEFAULT));
}
export async function forgetFacesAction(galleryId: string) {
  return run(() => P.forgetFaces(galleryId));
}

/** Marks photos scanned before outfits existed so the next scan measures them (fixes are kept). */
export async function rescanForOutfitsAction(galleryId: string): Promise<number> {
  await requireAdmin();
  return P.markOldScansForRescan(galleryId);
}
