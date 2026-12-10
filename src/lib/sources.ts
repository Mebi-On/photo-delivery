/** Fetch an item from Drive and turn it into something sharp can read. */
import pLimit from "p-limit";
import type { MediaItem } from "@/db/schema";
import { downloadFile, driveThumbnail } from "./drive";
import { decodeHeic, extractRawPreview, readMetaFromImage, convert, type KeptMeta, type OutputFormat, type OutputSize } from "./media";
import { config } from "./env";

export async function loadDecodable(item: MediaItem): Promise<{ image: Buffer; meta: KeptMeta }> {
  if (item.kind === "VIDEO") throw new Error("Videos cannot be converted");
  if (item.kind === "HEIC" || item.kind === "RAW") {
    try {
      const buf = await downloadFile(item.driveFileId);
      return item.kind === "HEIC" ? await decodeHeic(buf, item.fileName) : await extractRawPreview(buf, item.fileName);
    } catch (e) {
      // HEIC/RAW tools aren't available on serverless hosts: use Google's own rendering instead.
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
