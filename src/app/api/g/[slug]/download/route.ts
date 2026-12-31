import { redirect, unstable_rethrow } from "next/navigation";
import { db, schema } from "@/db";
import { ensureVisitor, getGalleryContext, inScope, keyBase } from "@/lib/access";
import { planDownload, validateChoice, zipFileName, singleFileName } from "@/lib/download-plan";
import { loadItemsForDownload } from "@/lib/load-items";
import { buildZip } from "@/lib/zip";
import { entrySource } from "@/lib/entry-source";
import { DriveError, streamFile } from "@/lib/drive";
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
export async function POST(req: Request, ctxArg: { params: Promise<{ slug: string }> }) {
  try {
    return await handle(req, ctxArg);
  } catch (e) {
    unstable_rethrow(e); // redirects to the background-download page
    console.error("[download] failed:", e);
    const message = e instanceof DriveError ? e.message : `Something went wrong preparing the download: ${e instanceof Error ? e.message : String(e)}`;
    return errorPage("The download couldn't start", message, e instanceof DriveError ? 502 : 500);
  }
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** A plain page that says what went wrong, instead of a bare "500". */
function errorPage(title: string, message: string, status: number) {
  return new Response(
    `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(title)}</title></head>
     <body style="font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;padding:40px;max-width:640px;margin:auto;line-height:1.5">
     <h2>${esc(title)}</h2><p>${esc(message)}</p><p><a href="javascript:history.back()">← Back to the gallery</a></p></body></html>`,
    { status, headers: { "Content-Type": "text/html; charset=utf-8" } },
  );
}

async function handle(req: Request, { params }: { params: Promise<{ slug: string }> }): Promise<Response> {
  const { slug } = await params;
  const ctx = await getGalleryContext(slug);
  if (ctx.state !== "ok" || !ctx.gallery) return errorPage("Not allowed", "This gallery or link isn't available to you any more. Open it again from its link.", 403);
  const gallery = ctx.gallery;
  if (!gallery.downloadsEnabled && !ctx.admin) return errorPage("Downloads are off", "The photographer has turned off downloads for this gallery.", 403);

  const form = await req.formData();
  // Lets the page know the file has started, so its "Preparing…" button can stop spinning.
  const token = String(form.get("dlToken") ?? "").replace(/[^a-z0-9]/gi, "").slice(0, 32);
  const started: Record<string, string> = token ? { "Set-Cookie": `dl_done_${token}=1; Path=/; Max-Age=120; SameSite=Lax` } : {};
  const itemIds = form.getAll("itemIds").map(String).flatMap((v) => v.split(",")).filter(Boolean).filter((id) => inScope(ctx, id));
  const choice = validateChoice(String(form.get("format") ?? ""), String(form.get("size") ?? "full"), ctx.admin ? ["original", "original_raw", "jpeg", "png", "webp"] : gallery.allowedFormats);
  if (!choice) return errorPage("That format isn't available", "Pick another format and try again.", 400);

  const items = await loadItemsForDownload(gallery.id, itemIds);
  if (!items.length) return errorPage("Nothing to download", "None of the selected photos are available. Go back, reload the page and select them again.", 400);
  const plan = planDownload(items, choice.format, { streamConvertLimit: convertLimit() });
  if (plan.mode === "job" && !workerEnabled()) {
    return errorPage("Too many photos to convert at once",
      `Converting to ${choice.format.toUpperCase()} works for up to ${convertLimit()} photos per download. You selected ${plan.convertCount}. Choose “Original” (no limit) or download in smaller batches.`, 400);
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
        "Content-Disposition": attachment(name), ...started,
      } });
    }
    const buf = await convertItem(items[0], entry.format, choice.size);
    return new Response(new Uint8Array(buf), { headers: {
      "Content-Type": FORMAT_INFO[entry.format].mime, "Content-Length": String(buf.length), "Content-Disposition": attachment(name), ...started,
    } });
  }

  await log("zip");
  const archive = buildZip(plan.entries, entrySource(new Map(items.map((i) => [i.id, i])), choice.size), { estimatedBytes: plan.estimatedBytes });
  req.signal.addEventListener("abort", () => archive.abort());
  return new Response(toWeb(archive), { headers: {
    "Content-Type": "application/zip",
    "Content-Disposition": attachment(zipFileName(ctx.scope ? `${gallery.name} - ${ctx.scope.folderName}` : gallery.name)),
    "Cache-Control": "no-store", ...started,
  } });
}

