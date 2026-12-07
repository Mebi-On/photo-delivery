/** Thumbnail + preview generation, shared by the worker and the on-demand media route. */
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { MediaItem } from "@/db/schema";
import { driveThumbnail, mediaRequest } from "./drive";
import { loadDecodable } from "./sources";
import { makeDerivatives, videoFrame } from "./media";
import { putObject } from "./storage";
import { config } from "./env";

const inFlight = new Map<string, Promise<MediaItem | null>>();

async function toWebp(buf: Buffer, size: number): Promise<Buffer> {
  return sharp(buf, { failOn: "none" }).rotate().resize(size, size, { fit: "inside", withoutEnlargement: true }).webp({ quality: size > 1000 ? 82 : 72 }).toBuffer();
}

/** Fast path: Google's thumbnails. Slow path: download the original and render it ourselves. */
async function render(item: MediaItem): Promise<{ thumb: Buffer; preview: Buffer; width: number | null; height: number | null }> {
  try {
    const [t, p] = await Promise.all([driveThumbnail(item.driveFileId, config.thumbSize), driveThumbnail(item.driveFileId, config.previewSize)]);
    if (t && p) {
      const preview = await toWebp(p, config.previewSize);
      const m = await sharp(preview).metadata();
      return { thumb: await toWebp(t, config.thumbSize), preview, width: m.width ?? null, height: m.height ?? null };
    }
  } catch (e) {
    console.warn(`[thumbs] Drive thumbnail unavailable for ${item.fileName}, rendering from original`, e instanceof Error ? e.message : e);
  }
  let source: Buffer;
  if (item.kind === "VIDEO") {
    const { url, headers } = await mediaRequest(item.driveFileId);
    source = await videoFrame(url, headers);
  } else {
    source = (await loadDecodable(item)).image;
  }
  const d = await makeDerivatives(source);
  return { thumb: d.thumb, preview: d.preview, width: d.width, height: d.height };
}

/** Make thumbnails for an item (once at a time per item). Returns the updated row. */
export function ensureThumbs(item: MediaItem): Promise<MediaItem | null> {
  if (item.thumbKey && item.thumbFor === item.modifiedTime) return Promise.resolve(item);
  const running = inFlight.get(item.id);
  if (running) return running;
  const p = (async () => {
    try {
      const r = await render(item);
      const thumbKey = `thumbs/${item.id}.webp`, previewKey = `previews/${item.id}.webp`;
      await Promise.all([putObject(thumbKey, r.thumb, "image/webp"), putObject(previewKey, r.preview, "image/webp")]);
      const [row] = await db.update(schema.mediaItems).set({
        thumbKey, previewKey, thumbFor: item.modifiedTime, thumbError: null,
        width: item.kind === "VIDEO" ? null : r.width, height: item.kind === "VIDEO" ? null : r.height,
      }).where(eq(schema.mediaItems.id, item.id)).returning();
      return row;
    } catch (e) {
      // Record the failure so we don't retry forever; the UI shows a placeholder.
      await db.update(schema.mediaItems).set({ thumbFor: item.modifiedTime, thumbError: String(e).slice(0, 500) }).where(eq(schema.mediaItems.id, item.id));
      console.error(`[thumbs] ${item.fileName}:`, e);
      return null;
    } finally {
      inFlight.delete(item.id);
    }
  })();
  inFlight.set(item.id, p);
  return p;
}
