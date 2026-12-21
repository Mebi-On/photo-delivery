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
  /** Capture time from the photo's EXIF as Drive reports it ("2024:05:01 14:03:22"), if any. */
  takenAt?: string | null;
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
  takenAt: string | null;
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
    rawDriveFileId: null, rawFileName: null, rawSize: null, takenAt: f.takenAt ?? null,
  };
}

/**
 * Group files into items. A JPEG/HEIC and a RAW with the same name in the same
 * folder become one item (JPEG shown, RAW offered as "Original RAW").
 * Videos never pair with images (e.g. iPhone Live Photos IMG_1.MOV + IMG_1.HEIC).
 */
export function planItems(all: DriveFile[]): PlannedItem[] {
  // Drive allows identical names: treat same folder + name + size as the same photo uploaded twice.
  const seenExact = new Set<string>();
  const files = all.filter((f) => {
    const k = `${f.section}/${f.name.toLowerCase()}#${f.size}`;
    if (seenExact.has(k)) return false;
    seenExact.add(k);
    return true;
  });
  const groups = new Map<string, { file: DriveFile; cls: FileClass }[]>();
  for (const f of files) {
    const cls = classify(f.name, f.mimeType);
    if (!cls) continue; // ignore PDFs, docs, sidecars (.xmp) etc.
    const group = cls === "VIDEO" ? "v" : "i";
    const key = `${f.section}/${baseNameOf(f.name).toLowerCase()}#${group}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push({ file: f, cls });
  }

  const out: PlannedItem[] = [];
  for (const [key, members] of groups) {
    if (key.endsWith("#v")) {
      members.sort((a, b) => a.file.name.localeCompare(b.file.name));
      members.forEach((m, i) => out.push(plain(m.file, "VIDEO", i === 0 ? key : `${key}.${extOf(m.file.name)}`)));
      continue;
    }
    const nonRaw = members.filter((m) => m.cls !== "RAW").sort((a, b) => rankNonRaw(a.file) - rankNonRaw(b.file));
    const raws = members.filter((m) => m.cls === "RAW").sort((a, b) => a.file.name.localeCompare(b.file.name));

    if (nonRaw.length > 0) {
      const primary = plain(nonRaw[0].file, nonRaw[0].cls, key);
      const raw = raws.shift();
      if (raw) {
        primary.rawDriveFileId = raw.file.id;
        primary.rawFileName = raw.file.name;
        primary.rawSize = raw.file.size;
      }
      out.push(primary);
      for (const extra of nonRaw.slice(1)) out.push(plain(extra.file, extra.cls, `${key}.${extOf(extra.file.name)}`));
    } else {
      const first = raws.shift()!;
      out.push(plain(first.file, "RAW", key));
    }
    for (const extraRaw of raws) out.push(plain(extraRaw.file, "RAW", `${key}.${extOf(extraRaw.file.name)}`));
  }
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
