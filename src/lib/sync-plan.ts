/**
 * Pure logic that turns a Drive folder listing into gallery items and works
 * out what changed since the last sync. No I/O here so it is easy to test.
 */
import { baseNameOf, classify, extOf, type FileClass } from "./media-types";

export interface DriveFile {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  /** Folder path relative to the collection root, "" for root. e.g. "Ceremony/Family" */
  section: string;
}

export interface PlannedItem {
  itemKey: string;
  section: string;
  baseName: string;
  kind: FileClass;
  driveFileId: string;
  fileName: string;
  mimeType: string;
  size: number;
  modifiedTime: string;
  rawDriveFileId: string | null;
  rawFileName: string | null;
  rawSize: number | null;
}

const NON_RAW_PREFERENCE = ["jpg", "jpeg", "png", "webp", "tif", "tiff", "heic", "heif", "avif", "gif"];

function rankNonRaw(f: DriveFile): number {
  const i = NON_RAW_PREFERENCE.indexOf(extOf(f.name));
  return i === -1 ? 99 : i;
}

function plain(f: DriveFile, kind: FileClass, itemKey: string): PlannedItem {
  return {
    itemKey, section: f.section, baseName: baseNameOf(f.name), kind,
    driveFileId: f.id, fileName: f.name, mimeType: f.mimeType, size: f.size, modifiedTime: f.modifiedTime,
    rawDriveFileId: null, rawFileName: null, rawSize: null,
  };
}

/**
 * Group files into items. A JPEG/HEIC and a RAW with the same name in the same
 * folder become one item (JPEG shown, RAW offered as "Original RAW").
 * Videos never pair with images (e.g. iPhone Live Photos IMG_1.MOV + IMG_1.HEIC).
 */
/** Where every Drive file went in a sync, so counts can be explained. */
export interface SyncReport {
  driveFiles: number;
  items: number;
  /** RAW files attached to the JPEG/HEIC of the same name (one photo, two files). */
  rawAttached: { name: string; section: string; to: string }[];
  /** Same name and size in the same folder: the same file uploaded twice. */
  duplicates: { name: string; section: string }[];
  /** Not a photo or video (PDF, .xmp sidecars…). */
  unsupported: { name: string; section: string }[];
  /** Couldn't be read at all (Google Docs, broken shortcuts…). */
  skipped: { name: string; section: string; reason: string }[];
}

export function planItems(all: DriveFile[], report?: SyncReport): PlannedItem[] {
  // Drive allows identical names: treat same folder + name + size as the same photo uploaded twice.
  const seenExact = new Set<string>();
  const files = all.filter((f) => {
    const k = `${f.section}/${f.name.toLowerCase()}#${f.size}`;
    if (seenExact.has(k)) { report?.duplicates.push({ name: f.name, section: f.section }); return false; }
    seenExact.add(k);
    return true;
  });
  const groups = new Map<string, { file: DriveFile; cls: FileClass }[]>();
  for (const f of files) {
    const cls = classify(f.name, f.mimeType);
    if (!cls) { report?.unsupported.push({ name: f.name, section: f.section }); continue; } // PDFs, docs, sidecars (.xmp) etc.
    const group = cls === "VIDEO" ? "v" : "i";
    const key = `${f.section}/${baseNameOf(f.name).toLowerCase()}#${group}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ file: f, cls });
  }

  const out: PlannedItem[] = [];
  // Several different files can share a name in one folder (two cameras, card resets): each needs its own key.
  const usedKeys = new Set<string>(groups.keys());
  const uniqueKey = (k: string) => { let u = k, n = 2; while (usedKeys.has(u)) u = `${k}~${n++}`; usedKeys.add(u); return u; };
  for (const [key, members] of groups) {
    if (key.endsWith("#v")) {
      members.sort((a, b) => a.file.name.localeCompare(b.file.name));
      members.forEach((m, i) => out.push(plain(m.file, "VIDEO", i === 0 ? key : uniqueKey(`${key}.${extOf(m.file.name)}`))));
      continue;
    }
    const nonRaw = members.filter((m) => m.cls !== "RAW").sort((a, b) => rankNonRaw(a.file) - rankNonRaw(b.file) || a.file.id.localeCompare(b.file.id));
    const raws = members.filter((m) => m.cls === "RAW").sort((a, b) => a.file.name.localeCompare(b.file.name) || a.file.id.localeCompare(b.file.id));

    if (nonRaw.length > 0) {
      const primary = plain(nonRaw[0].file, nonRaw[0].cls, key);
      const raw = raws.shift();
      if (raw) {
        report?.rawAttached.push({ name: raw.file.name, section: raw.file.section, to: nonRaw[0].file.name });
        primary.rawDriveFileId = raw.file.id;
        primary.rawFileName = raw.file.name;
        primary.rawSize = raw.file.size;
      }
      out.push(primary);
      for (const extra of nonRaw.slice(1)) out.push(plain(extra.file, extra.cls, uniqueKey(`${key}.${extOf(extra.file.name)}`)));
    } else {
      const first = raws.shift()!;
      out.push(plain(first.file, "RAW", key));
    }
    for (const extraRaw of raws) out.push(plain(extraRaw.file, "RAW", uniqueKey(`${key}.${extOf(extraRaw.file.name)}`)));
  }
  if (report) report.items = out.length;
  return out;
}

export interface ExistingItem {
  id: string;
  itemKey: string;
  driveFileId: string;
  modifiedTime: string;
  rawDriveFileId: string | null;
  fileName: string;
  removedAt: Date | null;
}

export interface Reconciliation {
  inserts: PlannedItem[];
  updates: { id: string; item: PlannedItem }[];
  /** Items no longer in Drive: hidden from clients, stars/comments kept. */
  removals: string[];
}

export function reconcile(existing: ExistingItem[], planned: PlannedItem[]): Reconciliation {
  const byKey = new Map(existing.map((e) => [e.itemKey, e]));
  const seen = new Set<string>();
  const result: Reconciliation = { inserts: [], updates: [], removals: [] };

  for (const p of planned) {
    seen.add(p.itemKey);
    const e = byKey.get(p.itemKey);
    if (!e) { result.inserts.push(p); continue; }
    const changed =
      e.removedAt !== null ||
      e.driveFileId !== p.driveFileId ||
      e.modifiedTime !== p.modifiedTime ||
      e.rawDriveFileId !== p.rawDriveFileId ||
      e.fileName !== p.fileName;
    if (changed) result.updates.push({ id: e.id, item: p });
  }
  for (const e of existing) {
    if (!seen.has(e.itemKey) && e.removedAt === null) result.removals.push(e.id);
  }
  return result;
}

/** Natural sort so DSC_2 comes before DSC_10. */
export const naturalCompare = new Intl.Collator(undefined, { numeric: true, sensitivity: "base" }).compare;
