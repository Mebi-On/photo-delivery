/** Fetch an item from Drive and turn it into something sharp can read. */
import pLimit from "p-limit";
import type { MediaItem } from "@/db/schema";
import { downloadFile } from "./drive";
import { decodeHeic, extractRawPreview, readMetaFromImage, convert, type KeptMeta, type OutputFormat, type OutputSize } from "./media";
import { config } from "./env";

export async function loadDecodable(item: MediaItem): Promise<{ image: Buffer; meta: KeptMeta }> {
  if (item.kind === "VIDEO") throw new Error("Videos cannot be converted");
  const buf = await downloadFile(item.driveFileId);
  if (item.kind === "HEIC") return decodeHeic(buf, item.fileName);
  if (item.kind === "RAW") return extractRawPreview(buf, item.fileName);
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
