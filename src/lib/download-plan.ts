/** Pure download planning (tested in tests/download-plan.test.ts). */
/** Extension with its original case, so originals keep their exact file name. */
function extOf(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  return i === -1 ? "" : fileName.slice(i + 1);
}
import { config } from "./env";

export const FORMATS = ["original", "original_raw", "jpeg", "png", "webp"] as const;
export const SIZES = ["full", "web"] as const;
export type Format = (typeof FORMATS)[number];
export type Size = (typeof SIZES)[number];

export const FORMAT_LABELS: Record<Format, string> = {
  original: "Original (as uploaded)",
  original_raw: "Original RAW (where available)",
  jpeg: "JPEG",
  png: "PNG",
  webp: "WebP",
};

export interface PlanItem {
  id: string;
  kind: "IMAGE" | "HEIC" | "RAW" | "VIDEO";
  section: string;
  baseName: string;
  fileName: string;
  driveFileId: string;
  size: number;
  rawDriveFileId: string | null;
  rawFileName: string | null;
  rawSize: number | null;
}

export type Entry =
  | { itemId: string; name: string; source: "drive"; fileId: string; bytes: number }
  | { itemId: string; name: string; source: "convert"; format: "jpeg" | "png" | "webp"; bytes: number };

export interface DownloadPlan {
  entries: Entry[];
  mode: "single" | "zip" | "job";
  convertCount: number;
  estimatedBytes: number;
}

const OUT_EXT = { jpeg: "jpg", png: "png", webp: "webp" } as const;

export function validateChoice(format: string, size: string, allowed: string[]): { format: Format; size: Size } | null {
  if (!(FORMATS as readonly string[]).includes(format) || !(SIZES as readonly string[]).includes(size)) return null;
  if (!allowed.includes(format)) return null;
  return { format: format as Format, size: size as Size };
}

type DistOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never;
type Draft = DistOmit<Entry, "name"> & { baseName: string; ext: string };

function entryFor(item: PlanItem, format: Format): Draft {
  // Videos are always delivered as-is.
  if (item.kind === "VIDEO" || format === "original") {
    return { itemId: item.id, source: "drive", fileId: item.driveFileId, bytes: item.size, baseName: item.baseName, ext: extOf(item.fileName) };
  }
  if (format === "original_raw") {
    if (item.rawDriveFileId) {
      return { itemId: item.id, source: "drive", fileId: item.rawDriveFileId, bytes: item.rawSize ?? 0, baseName: item.baseName, ext: extOf(item.rawFileName ?? "") };
    }
    // No RAW for this photo: fall back to the original file.
    return { itemId: item.id, source: "drive", fileId: item.driveFileId, bytes: item.size, baseName: item.baseName, ext: extOf(item.fileName) };
  }
  return { itemId: item.id, source: "convert", format, bytes: item.size, baseName: item.baseName, ext: OUT_EXT[format] };
}

/** Builds entry names (keeping section folders) and decides single/zip/background job. */
export function planDownload(items: PlanItem[], format: Format, opts: { streamConvertLimit?: number } = {}): DownloadPlan {
  const limit = opts.streamConvertLimit ?? config.streamConvertLimit;
  const used = new Set<string>();
  const entries: Entry[] = items.map((item) => {
    const e = entryFor(item, format);
    const folder = item.section ? `${item.section}/` : "";
    let name = `${folder}${e.baseName}${e.ext ? "." + e.ext : ""}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${folder}${e.baseName} (${n})${e.ext ? "." + e.ext : ""}`;
    used.add(name.toLowerCase());
    const { baseName: _b, ext: _e, ...rest } = e;
    return { ...rest, name } as Entry;
  });
  const convertCount = entries.filter((e) => e.source === "convert").length;
  const estimatedBytes = entries.reduce((a, e) => a + e.bytes, 0);
  const mode = entries.length === 1 ? "single" : convertCount > limit ? "job" : "zip";
  return { entries, mode, convertCount, estimatedBytes };
}

export function zipFileName(galleryName: string, date = new Date()): string {
  const slug = galleryName.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/\s+/g, "-").toLowerCase() || "gallery";
  return `${slug}-${date.toISOString().slice(0, 10)}.zip`;
}

/** The file name a single download is saved as (no folder). */
export function singleFileName(entry: Entry): string {
  return entry.name.split("/").pop()!;
}
