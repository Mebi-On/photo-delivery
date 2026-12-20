/** Fetch an item from Drive and turn it into something sharp can read. */
import pLimit from "p-limit";
import type { MediaItem } from "@/db/schema";
import { downloadFile, driveThumbnail, readFileRange } from "./drive";
import { extractEmbeddedPreview } from "./raw-preview";
import { decodeHeic, extractRawPreview, readMetaFromImage, convert, type KeptMeta, type OutputFormat, type OutputSize } from "./media";
import { config } from "./env";

export async function loadDecodable(item: MediaItem): Promise<{ image: Buffer; meta: KeptMeta }> {
  if (item.kind === "VIDEO") throw new Error("Videos cannot be converted");
  if (item.kind === "RAW") {
    // 1. The camera's embedded JPEG, read with byte ranges (works everywhere, no tools needed).
    try {
      const r = await extractEmbeddedPreview({ read: (start, length) => readFileRange(item.driveFileId, start, length) });
      if (r) return { image: r.image, meta: r.meta };
    } catch (e) { console.warn(`[raw] embedded preview failed for ${item.fileName}:`, e instanceof Error ? e.message : e); }
  }
  if (item.kind === "HEIC" || item.kind === "RAW") {
    try {
      // 2. Local tools (exiftool / libheif) where installed.
      const buf = await downloadFile(item.driveFileId);
      return item.kind === "HEIC" ? await decodeHeic(buf, item.fileName) : await extractRawPreview(buf, item.fileName);
    } catch (e) {
      // 3. Google's own rendering.
      const rendered = await driveThumbnail(item.driveFileId, 8000);
      if (!rendered) throw e;
      return { image: rendered, meta: {} };
    }
  }
  const buf = await downloadFile(item.driveFileId);
  return { image: buf, meta: await readMetaFromImage(buf) };
}

/** Shared limit so a few big downloads can't starve the server's CPU. */
const limit = pLimit(config.maxConcurrentConversions);

export function convertItem(item: MediaItem, format: OutputFormat, size: OutputSize): Promise<Buffer> {
  return limit(async () => {
    const { image, meta } = await loadDecodable(item);
    return convert(image, format, size, meta);
  });
}
