export type FileClass = "IMAGE" | "HEIC" | "RAW" | "VIDEO";

const IMAGE = ["jpg", "jpeg", "png", "webp", "tif", "tiff", "gif", "avif"];
const HEIC = ["heic", "heif"];
const RAW = ["cr2", "cr3", "crw", "nef", "nrw", "arw", "srf", "sr2", "dng", "raf", "orf", "rw2", "pef", "srw", "x3f", "3fr", "iiq", "erf", "kdc", "mrw", "rwl"];
const VIDEO = ["mp4", "mov", "m4v", "webm", "avi", "mkv", "mts", "m2ts", "3gp", "wmv"];
/** Videos most browsers can play inline (codec permitting). */
const BROWSER_VIDEO = ["mp4", "mov", "m4v", "webm"];

export function extOf(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  return i === -1 ? "" : fileName.slice(i + 1).toLowerCase();
}

export function baseNameOf(fileName: string): string {
  const i = fileName.lastIndexOf(".");
  return i <= 0 ? fileName : fileName.slice(0, i);
}

/** Classify a Drive file. Returns null for files we ignore (PDFs, docs, etc). */
export function classify(fileName: string, mimeType = ""): FileClass | null {
  const ext = extOf(fileName);
  if (RAW.includes(ext)) return "RAW";
  if (HEIC.includes(ext) || mimeType === "image/heic" || mimeType === "image/heif") return "HEIC";
  if (IMAGE.includes(ext)) return "IMAGE";
  if (VIDEO.includes(ext) || mimeType.startsWith("video/")) return "VIDEO";
  if (mimeType.startsWith("image/")) return "IMAGE";
  return null;
}

export function isBrowserPlayable(fileName: string): boolean {
  return BROWSER_VIDEO.includes(extOf(fileName));
}

export function videoMime(fileName: string): string {
  const ext = extOf(fileName);
  if (ext === "webm") return "video/webm";
  if (ext === "mov") return "video/quicktime";
  return "video/mp4";
}
