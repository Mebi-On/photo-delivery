/**
 * "Group by person": stores face fingerprints found in the browser, groups them
 * into people, and keeps people linked to their folders. Admin only (callers
 * check). Face data is never sent to clients.
 */
import { and, asc, eq, inArray, isNull, ne, or, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Person } from "@/db/schema";
import { addToFolder, createFolder, deleteFolder, FolderError, removeFromFolder, renameFolder } from "./folders";

import { eventKey, groupFaces, type Anchor, type FaceIn } from "./people-group";
import { OUTFIT_BUCKETS } from "./outfit";
export { distance, groupFaces } from "./people-group";

export interface ScannedFace { x: number; y: number; w: number; h: number; score: number; descriptor: number[]; outfit?: number[] | null }

/** How alike two faces must be (fingerprint distance). Lower = stricter. */
export const STRICTNESS = { strict: 0.42, default: 0.5, loose: 0.58 } as const;
export const MIN_PHOTOS_DEFAULT = 2;
export const ONE_OFFS = "One-offs";

// ---------- storage ----------

/** Save what the browser found in one photo (replaces any earlier scan of it). */
export async function saveScan(collectionId: string, itemId: string, found: ScannedFace[]): Promise<void> {
  const item = await db.query.mediaItems.findFirst({ where: and(eq(schema.mediaItems.id, itemId), eq(schema.mediaItems.collectionId, collectionId)) });
  if (!item) throw new FolderError("Photo not found");
  await db.transaction(async (tx) => {
    // A rescan keeps your fixes: a face in the same spot keeps its person and "not this person" mark.
    const before = await tx.select().from(schema.faces).where(eq(schema.faces.itemId, itemId));
    await tx.delete(schema.faces).where(eq(schema.faces.itemId, itemId));
    const clean = found.filter((f) => Array.isArray(f.descriptor) && f.descriptor.length === 128 && f.descriptor.every(Number.isFinite)).slice(0, 60);
    if (clean.length) {
      await tx.insert(schema.faces).values(clean.map((f) => {
        const box = { x: clamp01(f.x), y: clamp01(f.y), w: clamp01(f.w), h: clamp01(f.h) };
        const old = before.find((o) => overlap(o, box) > 0.4);
        // [] = measured, nothing readable; null is only left on faces scanned before outfits existed.
        const outfit = Array.isArray(f.outfit) && f.outfit.length === OUTFIT_BUCKETS && f.outfit.every(Number.isFinite) ? f.outfit : [];
        return {
          collectionId, itemId, score: f.score, descriptor: f.descriptor, outfit, ...box,
          personId: old?.personId ?? null, pinned: old?.pinned ?? false, viaOutfit: old?.viaOutfit ?? false,
        };
      }));
    }
    await tx.update(schema.mediaItems).set({ facesScannedFor: item.modifiedTime }).where(eq(schema.mediaItems.id, itemId));
  });
}
/** Intersection over union of two boxes (0–1). */
function overlap(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number {
  const ix = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x));
  const iy = Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const i = ix * iy;
  return i / (a.w * a.h + b.w * b.h - i || 1);
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, Number(v) || 0));

/** Photos that still need scanning (new, or changed since their last scan). Videos are skipped. */
export async function pendingScan(collectionId: string): Promise<{ id: string }[]> {
  return db.select({ id: schema.mediaItems.id }).from(schema.mediaItems).where(and(
    eq(schema.mediaItems.collectionId, collectionId),
    isNull(schema.mediaItems.removedAt),
    ne(schema.mediaItems.kind, "VIDEO"),
    or(isNull(schema.mediaItems.facesScannedFor), ne(schema.mediaItems.facesScannedFor, schema.mediaItems.modifiedTime)),
  )).orderBy(asc(schema.mediaItems.section), asc(schema.mediaItems.fileName));
}

/** A person you've confirmed (named or turned into a folder) is kept; others are regrouped freely. */
const isAnchored = (p: Person) => !!p.name || !!p.folderId;

/**
 * (Re)group faces. Confirmed people keep their faces and attract new matching
 * ones; everything else is regrouped with the given strictness.
 */
export async function regroup(collectionId: string, threshold: number = STRICTNESS.default): Promise<void> {
  const people = await db.select().from(schema.people).where(eq(schema.people.collectionId, collectionId));
  const anchoredIds = new Set(people.filter(isAnchored).map((p) => p.id));
  const rows = await db.select({
    id: schema.faces.id, itemId: schema.faces.itemId, personId: schema.faces.personId, score: schema.faces.score,
    descriptor: schema.faces.descriptor, outfit: schema.faces.outfit, pinned: schema.faces.pinned,
    takenAt: schema.mediaItems.takenAt, section: schema.mediaItems.section,
  }).from(schema.faces).innerJoin(schema.mediaItems, eq(schema.faces.itemId, schema.mediaItems.id))
    .where(and(eq(schema.faces.collectionId, collectionId), isNull(schema.mediaItems.removedAt)));
  const all = rows.map((r) => ({ ...r, outfit: r.outfit?.length ? r.outfit : null, event: eventKey(r.takenAt, r.section) } satisfies FaceIn & { personId: string | null; pinned: boolean }));

  const anchors: Anchor[] = [...anchoredIds].map((id) => ({ id, faces: all.filter((f) => f.personId === id) })).filter((a) => a.faces.length > 0);
  const free = all.filter((f) => !f.pinned && !(f.personId && anchoredIds.has(f.personId)));
  const { toAnchor, clusters, viaOutfit } = groupFaces(free, anchors, threshold);

  await db.transaction(async (tx) => {
    // Drop unconfirmed people; their faces are regrouped below.
    const loose = people.filter((p) => !isAnchored(p)).map((p) => p.id);
    if (loose.length) await tx.delete(schema.people).where(inArray(schema.people.id, loose));
    if (free.length) await tx.update(schema.faces).set({ viaOutfit: false }).where(inArray(schema.faces.id, free.map((f) => f.id)));
    for (const [faceId, personId] of toAnchor) await tx.update(schema.faces).set({ personId, viaOutfit: viaOutfit.has(faceId) }).where(eq(schema.faces.id, faceId));
    for (const ids of clusters) {
      const [p] = await tx.insert(schema.people).values({ collectionId }).returning();
      await tx.update(schema.faces).set({ personId: p.id }).where(inArray(schema.faces.id, ids));
      const viaIds = ids.filter((i) => viaOutfit.has(i));
      if (viaIds.length) await tx.update(schema.faces).set({ viaOutfit: true }).where(inArray(schema.faces.id, viaIds));
    }
  });
  await syncFolders(collectionId);
}

export interface PersonView {
  id: string; label: string; name: string | null; skipped: boolean;
  folderId: string | null; folderName: string | null; shareToken: string | null;
  photoCount: number; itemIds: string[];
  faces: { id: string; itemId: string; x: number; y: number; w: number; h: number; viaOutfit: boolean }[];
}

/** People with their photos, biggest first. Unnamed people are "Person 1, 2…" in order of first appearance. */
export async function listPeople(collectionId: string): Promise<PersonView[]> {
  const people = await db.select().from(schema.people).where(eq(schema.people.collectionId, collectionId)).orderBy(asc(schema.people.createdAt));
  if (!people.length) return [];
  const faces = await db.select({ id: schema.faces.id, itemId: schema.faces.itemId, personId: schema.faces.personId, x: schema.faces.x, y: schema.faces.y, w: schema.faces.w, h: schema.faces.h, score: schema.faces.score, viaOutfit: schema.faces.viaOutfit })
    .from(schema.faces).innerJoin(schema.mediaItems, eq(schema.faces.itemId, schema.mediaItems.id))
    .where(and(eq(schema.faces.collectionId, collectionId), isNull(schema.mediaItems.removedAt), inArray(schema.faces.personId, people.map((p) => p.id))));
  const folderRows = await db.select({ id: schema.folders.id, name: schema.folders.name, shareToken: schema.folders.shareToken }).from(schema.folders).where(eq(schema.folders.collectionId, collectionId));
  const folderById = new Map(folderRows.map((f) => [f.id, f]));
  // Unnamed people are "Person N", skipping numbers already used as names (e.g. a folder kept as "Person 1").
  const used = new Set(people.map((p) => p.name?.toLowerCase()).filter(Boolean));
  let n = 0;
  const nextLabel = () => { let l; do l = `Person ${++n}`; while (used.has(l.toLowerCase())); return l; };
  return people.map((p) => {
    const mine = faces.filter((f) => f.personId === p.id).sort((a, b) => b.score - a.score);
    const itemIds = [...new Set(mine.map((f) => f.itemId))];
    const folder = p.folderId ? folderById.get(p.folderId) : undefined;
    return {
      id: p.id, name: p.name, skipped: p.skipped, label: p.name ?? nextLabel(),
      folderId: folder?.id ?? null, folderName: folder?.name ?? null, shareToken: folder?.shareToken ?? null,
      photoCount: itemIds.length, itemIds,
      faces: mine.map(({ id, itemId, x, y, w, h, viaOutfit }) => ({ id, itemId, x, y, w, h, viaOutfit })),
    };
  }).filter((p) => p.photoCount > 0).sort((a, b) => b.photoCount - a.photoCount);
}

export async function scanStats(collectionId: string) {
  const [{ scanned, total }] = await db.select({
    total: sql<number>`count(*) filter (where ${schema.mediaItems.kind} <> 'VIDEO')::int`,
    scanned: sql<number>`count(*) filter (where ${schema.mediaItems.kind} <> 'VIDEO' and ${schema.mediaItems.facesScannedFor} = ${schema.mediaItems.modifiedTime})::int`,
  }).from(schema.mediaItems).where(and(eq(schema.mediaItems.collectionId, collectionId), isNull(schema.mediaItems.removedAt)));
  const [{ faces, oldScans }] = await db.select({
    faces: sql<number>`count(*)::int`,
    oldScans: sql<number>`count(distinct ${schema.faces.itemId}) filter (where ${schema.faces.outfit} is null)::int`,
  }).from(schema.faces).where(eq(schema.faces.collectionId, collectionId));
  return { total, scanned, pending: total - scanned, faces, oldScans };
}

async function getPerson(personId: string): Promise<Person> {
  const p = await db.query.people.findFirst({ where: eq(schema.people.id, personId) });
  if (!p) throw new FolderError("Person not found");
  return p;
}

export async function renamePerson(personId: string, name: string): Promise<void> {
  const p = await getPerson(personId);
  const n = name.trim().replace(/\s+/g, " ").slice(0, 60);
  if (p.folderId && n) await renameFolder(p.folderId, n); // keeps folder and person in step; throws on a clash
  await db.update(schema.people).set({ name: n || null }).where(eq(schema.people.id, personId));
}

export async function setSkipped(personId: string, skipped: boolean): Promise<void> {
  await db.update(schema.people).set({ skipped }).where(eq(schema.people.id, personId));
}

/** Move all of `sourceId` into `targetId` (and merge their folders). */
export async function mergePeople(sourceId: string, targetId: string): Promise<void> {
  if (sourceId === targetId) return;
  const [s, t] = [await getPerson(sourceId), await getPerson(targetId)];
  if (s.collectionId !== t.collectionId) throw new FolderError("People are in different galleries");
  await db.update(schema.faces).set({ personId: t.id }).where(eq(schema.faces.personId, s.id));
  let folderId = t.folderId;
  if (s.folderId && t.folderId) {
    const items = await db.select({ itemId: schema.folderItems.itemId }).from(schema.folderItems).where(eq(schema.folderItems.folderId, s.folderId));
    await addToFolder(t.folderId, items.map((i) => i.itemId));
    await deleteFolder(s.folderId);
  } else if (s.folderId) {
    folderId = s.folderId;
  }
  await db.update(schema.people).set({ folderId, name: t.name ?? s.name }).where(eq(schema.people.id, t.id));
  await db.delete(schema.people).where(eq(schema.people.id, s.id));
  if (folderId && (t.name ?? s.name)) await renameFolder(folderId, (t.name ?? s.name)!).catch(() => {});
  await syncFolders(t.collectionId);
}

/** "Not this person": take a face out of its person; it won't be regrouped into anyone automatically. */
export async function removeFace(faceId: string): Promise<void> {
  const f = await db.query.faces.findFirst({ where: eq(schema.faces.id, faceId) });
  if (!f) return;
  await db.update(schema.faces).set({ personId: null, pinned: true }).where(eq(schema.faces.id, faceId));
  if (f.personId) {
    const p = await getPerson(f.personId);
    const stillThere = await db.query.faces.findFirst({ where: and(eq(schema.faces.personId, p.id), eq(schema.faces.itemId, f.itemId)) });
    if (p.folderId && !stillThere) await removeFromFolder(p.folderId, [f.itemId]);
  }
  await syncFolders(f.collectionId);
}

async function uniqueFolderName(collectionId: string, wanted: string): Promise<string> {
  const names = new Set((await db.select({ name: schema.folders.name }).from(schema.folders).where(eq(schema.folders.collectionId, collectionId))).map((r) => r.name.toLowerCase()));
  if (!names.has(wanted.toLowerCase())) return wanted;
  for (let i = 2; ; i++) if (!names.has(`${wanted} (${i})`.toLowerCase())) return `${wanted} (${i})`;
}

/**
 * Create a folder for each person (not skipped, in at least `minPhotos` photos)
 * and fill "One-offs" with photos that have faces but belong to nobody's folder.
 */
export async function createPeopleFolders(collectionId: string, minPhotos = MIN_PHOTOS_DEFAULT): Promise<{ created: number }> {
  const list = await listPeople(collectionId);
  let created = 0;
  for (const p of list) {
    if (p.skipped || p.folderId || p.photoCount < minPhotos) continue;
    const name = await uniqueFolderName(collectionId, p.name ?? p.label);
    const folder = await createFolder(collectionId, name, p.itemIds);
    await db.update(schema.folders).set({ kind: "person" }).where(eq(schema.folders.id, folder.id));
    await db.update(schema.people).set({ folderId: folder.id, name: p.name ?? name }).where(eq(schema.people.id, p.id));
    created++;
  }
  await syncFolders(collectionId, { ensureOneOffs: true });
  return { created };
}

/**
 * Keep folders in step with people: every photo of a linked person is in their
 * folder, and One-offs holds face photos that aren't in any person's folder.
 */
export async function syncFolders(collectionId: string, opts: { ensureOneOffs?: boolean } = {}): Promise<void> {
  const linked = await db.select().from(schema.people).where(and(eq(schema.people.collectionId, collectionId), sql`${schema.people.folderId} is not null`));
  const faceRows = await db.select({ itemId: schema.faces.itemId, personId: schema.faces.personId }).from(schema.faces)
    .innerJoin(schema.mediaItems, eq(schema.faces.itemId, schema.mediaItems.id))
    .where(and(eq(schema.faces.collectionId, collectionId), isNull(schema.mediaItems.removedAt)));
  const inPersonFolder = new Set<string>();
  for (const p of linked) {
    const items = [...new Set(faceRows.filter((f) => f.personId === p.id).map((f) => f.itemId))];
    if (items.length) await addToFolder(p.folderId!, items);
    items.forEach((i) => inPersonFolder.add(i));
  }
  // Photos already in a person folder by hand also count as filed.
  if (linked.length) {
    const manual = await db.select({ itemId: schema.folderItems.itemId }).from(schema.folderItems).where(inArray(schema.folderItems.folderId, linked.map((p) => p.folderId!)));
    manual.forEach((m) => inPersonFolder.add(m.itemId));
  }
  let oneOffs = await db.query.folders.findFirst({ where: and(eq(schema.folders.collectionId, collectionId), eq(schema.folders.kind, "oneoffs")) });
  const withFaces = [...new Set(faceRows.map((f) => f.itemId))];
  const shouldBe = withFaces.filter((i) => !inPersonFolder.has(i));
  if (!oneOffs && opts.ensureOneOffs && shouldBe.length) {
    oneOffs = await createFolder(collectionId, await uniqueFolderName(collectionId, ONE_OFFS));
    await db.update(schema.folders).set({ kind: "oneoffs" }).where(eq(schema.folders.id, oneOffs.id));
  }
  if (!oneOffs) return;
  const current = (await db.select({ itemId: schema.folderItems.itemId }).from(schema.folderItems).where(eq(schema.folderItems.folderId, oneOffs.id))).map((r) => r.itemId);
  const want = new Set(shouldBe);
  await addToFolder(oneOffs.id, shouldBe.filter((i) => !current.includes(i)));
  await removeFromFolder(oneOffs.id, current.filter((i) => !want.has(i)));
}

/** Wipe all face data for a gallery. Folders stay (they become ordinary folders). */
export async function forgetFaces(collectionId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(schema.faces).where(eq(schema.faces.collectionId, collectionId));
    await tx.delete(schema.people).where(eq(schema.people.collectionId, collectionId));
    await tx.update(schema.mediaItems).set({ facesScannedFor: null }).where(eq(schema.mediaItems.collectionId, collectionId));
    await tx.update(schema.folders).set({ kind: "manual" }).where(and(eq(schema.folders.collectionId, collectionId), inArray(schema.folders.kind, ["person", "oneoffs"])));
  });
}

/** Photos taken out of a person's folder by hand: that person's face in them is let go (and won't come back on regroup). */
export async function forgetPersonInPhotos(folderId: string, itemIds: string[]): Promise<void> {
  if (!itemIds.length) return;
  const person = await db.query.people.findFirst({ where: eq(schema.people.folderId, folderId) });
  if (!person) return;
  await db.update(schema.faces).set({ personId: null, pinned: true })
    .where(and(eq(schema.faces.personId, person.id), inArray(schema.faces.itemId, itemIds)));
  await syncFolders(person.collectionId);
}

/** "Rescan to use outfits": photos scanned before outfits were measured are scanned again (fixes are kept). */
export async function markOldScansForRescan(collectionId: string): Promise<number> {
  const items = await db.selectDistinct({ itemId: schema.faces.itemId }).from(schema.faces)
    .where(and(eq(schema.faces.collectionId, collectionId), isNull(schema.faces.outfit)));
  if (!items.length) return 0;
  await db.update(schema.mediaItems).set({ facesScannedFor: null }).where(inArray(schema.mediaItems.id, items.map((i) => i.itemId)));
  return items.length;
}
