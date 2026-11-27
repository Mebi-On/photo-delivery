import type { MediaItem } from "@/db/schema";
import type { Entry } from "./download-plan";
import type { OutputSize } from "./media";
import { streamFile } from "./drive";
import { convertItem } from "./sources";
import type { EntrySource } from "./zip";

/** Where each ZIP entry's bytes come from: straight from Drive, or converted. */
export function entrySource(items: Map<string, MediaItem>, size: OutputSize): EntrySource {
  return async (entry: Entry) => {
    if (entry.source === "drive") return (await streamFile(entry.fileId)).body;
    const item = items.get(entry.itemId);
    if (!item) throw new Error(`Item ${entry.itemId} missing`);
    return convertItem(item, entry.format, size);
  };
}
