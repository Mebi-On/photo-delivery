import { itemAccess } from "@/lib/access";
import { getObject } from "@/lib/storage";
import { streamFile } from "@/lib/drive";
import { toWeb } from "@/lib/http";
import { videoMime } from "@/lib/media-types";

export const dynamic = "force-dynamic";

/** thumb | preview: cached WebP derivatives. stream: video bytes with Range support. */
export async function GET(req: Request, { params }: { params: Promise<{ itemId: string; variant: string }> }) {
  const { itemId, variant } = await params;
  const access = await itemAccess(itemId);
  if (!access) return new Response("Not found", { status: 404 });
  const { item, collection } = access;
  const cache = collection.type === "ALBUM" ? "public, max-age=3600" : "private, max-age=86400";

  if (variant === "thumb" || variant === "preview") {
    const key = variant === "thumb" ? item.thumbKey : item.previewKey;
    if (!key) return new Response("Still processing", { status: 404, headers: { "Cache-Control": "no-store" } });
    const obj = await getObject(key);
    return new Response(obj.body, { headers: { "Content-Type": "image/webp", "Cache-Control": cache, ...(obj.length ? { "Content-Length": String(obj.length) } : {}) } });
  }

  if (variant === "stream" && item.kind === "VIDEO") {
    const s = await streamFile(item.driveFileId, req.headers.get("range"));
    const headers: Record<string, string> = { "Accept-Ranges": "bytes", "Content-Type": videoMime(item.fileName), "Cache-Control": "private, no-transform" };
    if (s.headers["content-length"]) headers["Content-Length"] = s.headers["content-length"];
    if (s.headers["content-range"]) headers["Content-Range"] = s.headers["content-range"];
    return new Response(toWeb(s.body), { status: s.status === 206 ? 206 : 200, headers });
  }

  return new Response("Not found", { status: 404 });
}
