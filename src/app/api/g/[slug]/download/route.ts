import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { ensureVisitor, getGalleryContext, inScope, keyBase } from "@/lib/access";
import { planDownload, validateChoice, zipFileName, singleFileName } from "@/lib/download-plan";
import { loadItemsForDownload } from "@/lib/load-items";
import { buildZip } from "@/lib/zip";
import { entrySource } from "@/lib/entry-source";
import { streamFile } from "@/lib/drive";
import { convertItem } from "@/lib/sources";
import { FORMAT_INFO } from "@/lib/media";
import { enqueueZip, workerEnabled } from "@/lib/jobs";
import { convertLimit } from "@/lib/env";
import { attachment, toWeb } from "@/lib/http";

export const dynamic = "force-dynamic";
export const maxDuration = 300; // Vercel Hobby limit; big converted sets go to the background job instead

/**
 * Form POST with itemIds (repeated), format, size.
 * 1 item → the file itself; 2+ → streamed ZIP; many conversions → background job.
 */
export async function POST(req: Request, { params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await getGalleryContext(slug);
  if (ctx.state !== "ok" || !ctx.gallery) return new Response("Not allowed", { status: 403 });
  const gallery = ctx.gallery;
  if (!gallery.downloadsEnabled && !ctx.admin) return new Response("Downloads are turned off for this gallery", { status: 403 });

  const form = await req.formData();
  const itemIds = form.getAll("itemIds").map(String).flatMap((v) => v.split(",")).filter(Boolean).filter((id) => inScope(ctx, id));
  const choice = validateChoice(String(form.get("format") ?? ""), String(form.get("size") ?? "full"), ctx.admin ? ["original", "original_raw", "jpeg", "png", "webp"] : gallery.allowedFormats);
  if (!choice) return new Response("That format is not available", { status: 400 });

  const items = await loadItemsForDownload(gallery.id, itemIds);
  if (!items.length) return new Response("Nothing selected", { status: 400 });
  const plan = planDownload(items, choice.format, { streamConvertLimit: convertLimit() });
  if (plan.mode === "job" && !workerEnabled()) {
    return new Response(
      `<!DOCTYPE html><html><body style="font-family:sans-serif;padding:40px"><h2>Too many photos to convert at once</h2>
       <p>Converting to ${choice.format.toUpperCase()} works for up to ${convertLimit()} photos per download. You selected ${plan.convertCount}.</p>
       <p>Choose <strong>Original</strong> (no limit) or download in smaller batches.</p><p><a href="javascript:history.back()">← Back</a></p></body></html>`,
      { status: 400, headers: { "Content-Type": "text/html; charset=utf-8" } },
    );
  }

  // The download log is a record of what clients took; the photographer's own downloads aren't logged.
  const log = async (mode: string) => ctx.admin && !ctx.visitor ? undefined : db.insert(schema.downloadLogs).values({
    collectionId: gallery.id, visitorId: ctx.visitor?.id ?? null, itemIds: items.map((i) => i.id), format: choice.format, size: choice.size, mode,
  });

  if (plan.mode === "job") {
    // The job page is only shown to the browser that started it, so make sure it has a visitor.
    const visitor = ctx.admin && !ctx.visitor ? null : await ensureVisitor(gallery.id, ctx.visitor, ctx.scope?.folderId ?? null);
    const [job] = await db.insert(schema.downloadJobs).values({
      collectionId: gallery.id, visitorId: visitor?.id ?? null, itemIds: items.map((i) => i.id),
      format: choice.format, size: choice.size, total: plan.entries.length,
    }).returning();
    await enqueueZip(job.id);
    await log("job");
    redirect(`${keyBase(slug)}/downloads/${job.id}`);
  }

  if (plan.mode === "single") {
    const entry = plan.entries[0];
    await log("single");
    const name = singleFileName(entry);
    if (entry.source === "drive") {
      const s = await streamFile(entry.fileId);
      return new Response(toWeb(s.body), { headers: {
        "Content-Type": s.headers["content-type"] ?? "application/octet-stream",
        ...(s.headers["content-length"] ? { "Content-Length": s.headers["content-length"] } : {}),
        "Content-Disposition": attachment(name),
      } });
    }
    const buf = await convertItem(items[0], entry.format, choice.size);
    return new Response(new Uint8Array(buf), { headers: {
      "Content-Type": FORMAT_INFO[entry.format].mime, "Content-Length": String(buf.length), "Content-Disposition": attachment(name),
    } });
  }

  await log("zip");
  const archive = buildZip(plan.entries, entrySource(new Map(items.map((i) => [i.id, i])), choice.size), { estimatedBytes: plan.estimatedBytes });
  req.signal.addEventListener("abort", () => archive.abort());
  return new Response(toWeb(archive), { headers: {
    "Content-Type": "application/zip",
    "Content-Disposition": attachment(zipFileName(ctx.scope ? `${gallery.name} - ${ctx.scope.folderName}` : gallery.name)),
    "Cache-Control": "no-store",
  } });
}

