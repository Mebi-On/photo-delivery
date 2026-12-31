import Link from "next/link";
import { GalleryTheme } from "@/components/GalleryTheme";
import { ThemeToggle } from "@/components/ThemeToggle";
import { notFound, redirect } from "next/navigation";
import { adminVisitor, getGalleryContext, inScope, keyBase } from "@/lib/access";
import { loadComments, loadGalleryItems } from "@/lib/gallery-data";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import { MediaView } from "@/components/MediaView";
import { KeyNav } from "@/components/KeyNav";
import { StarButton } from "./StarButton";
import { FileInfo } from "@/components/FileInfo";
import { FolderTags } from "./FolderTags";
import { listFolders } from "@/lib/folders";
import { addComment, deleteComment, editComment } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

export default async function ViewerPage({ params }: { params: Promise<{ slug: string; itemId: string }> }) {
  const { slug, itemId } = await params;
  const ctx = await getGalleryContext(slug);
  if (ctx.state === "not_found" || !ctx.gallery) notFound();
  const base = keyBase(slug);
  if (ctx.state !== "ok") redirect(base);
  const g = ctx.gallery;

  const starrer = ctx.visitor ?? (ctx.admin ? await adminVisitor(g.id, false) : null);
  const items = (await loadGalleryItems(g.id, starrer?.id ?? null)).filter((i) => inScope(ctx, i.id));
  const idx = items.findIndex((i) => i.id === itemId);
  if (idx === -1) notFound();
  const item = items[idx];
  const prev = idx > 0 ? `${base}/i/${items[idx - 1].id}` : undefined;
  const next = idx < items.length - 1 ? `${base}/i/${items[idx + 1].id}` : undefined;
  const comments = g.commentsEnabled || ctx.admin ? await loadComments(item.id) : [];
  const folderTags = ctx.admin && !ctx.scope ? (await listFolders(g.id)).map((f) => ({ id: f.id, name: f.name, has: f.itemIds.includes(item.id) })) : null;
  const formats = (ctx.admin ? [...FORMATS] : FORMATS.filter((f) => g.allowedFormats.includes(f)))
    .filter((f) => item.kind !== "VIDEO" || f === "original")
    .filter((f) => f !== "original_raw" || item.hasRaw || item.kind === "RAW");

  return (
    <main>
      <GalleryTheme theme={g.theme} />
      <KeyNav prev={prev} next={next} back={base} />
      <div className="row">
        <Link href={base} className="btn">← Back to {ctx.scope ? "photos" : "gallery"}</Link>
        <span className="spacer" />
        {prev ? <Link href={prev} className="btn">‹ Previous</Link> : <button disabled>‹ Previous</button>}
        <span className="muted">{idx + 1} / {items.length}</span>
        {next ? <Link href={next} className="btn">Next ›</Link> : <button disabled>Next ›</button>}
        <ThemeToggle />
      </div>
      <h1 style={{ fontSize: 20 }}>{item.fileName}</h1>
      {item.section && <p className="muted">{item.section}</p>}

      <div className="viewer">
        <div className="media"><MediaView item={item} /></div>
        <aside>
          {g.starsEnabled && (
            <p><StarButton slug={slug} itemId={item.id} starred={item.starredByMe} count={item.starCount} canStar /> </p>
          )}

          {folderTags && <FolderTags itemId={item.id} galleryId={g.id} folders={folderTags} />}

          <details>
            <summary className="muted">File information</summary>
            <FileInfo item={item} />
          </details>

          {(g.downloadsEnabled || ctx.admin) && formats.length > 0 && (
            <form method="post" action={`/api/g/${encodeURIComponent(slug)}/download`} className="form" data-download>
              <input type="hidden" name="itemIds" value={item.id} />
              <p><label>Format <select name="format">{formats.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}</select></label></p>
              {item.kind !== "VIDEO" && (
                <p><label>Size <select name="size"><option value="full">Full resolution</option><option value="web">Web size (2048px)</option></select></label></p>
              )}
              <button className="primary">Download</button>
            </form>
          )}

          {(g.commentsEnabled || ctx.admin) && (
            <section>
              <h2>Comments</h2>
              {comments.length === 0 && <p className="muted">No comments yet.</p>}
              {comments.map((c) => {
                const mine = ctx.visitor ? c.visitorId === ctx.visitor.id : ctx.admin && c.isAdmin;
                return (
                  <div key={c.id} className={`comment${c.isAdmin ? " admin" : ""}`}>
                    <span className="who">{c.isAdmin ? "Photographer" : c.authorName ?? "Guest"}</span>{" "}
                    <span className="muted">{c.createdAt.toLocaleString()}{c.editedAt ? " (edited)" : ""}</span>
                    <p>{c.body}</p>
                    <div className="row">
                      {mine && (
                        <details>
                          <summary className="muted">Edit</summary>
                          <form action={editComment.bind(null, slug, c.id)}>
                            <textarea name="body" defaultValue={c.body} required rows={3} />
                            <SubmitButton pendingText="Saving…">Save</SubmitButton>
                          </form>
                        </details>
                      )}
                      {(mine || ctx.admin) && (
                        <form action={deleteComment.bind(null, slug, c.id)}><SubmitButton className="danger" pendingText="Deleting…">Delete</SubmitButton></form>
                      )}
                    </div>
                  </div>
                );
              })}
              <form action={addComment.bind(null, slug, item.id)}>
                {!(ctx.admin && !ctx.visitor) && !ctx.visitor?.name && (
                  <p><input name="name" required maxLength={80} placeholder="Your name (shown with your comment)" aria-label="Your name" style={{ width: "100%" }} /></p>
                )}
                <p><textarea name="body" required rows={3} placeholder={ctx.admin && !ctx.visitor ? "Reply as the photographer" : "Add a comment"} /></p>
                <SubmitButton className="primary" pendingText="Posting…">Post comment</SubmitButton>
              </form>
            </section>
          )}
        </aside>
      </div>
    </main>
  );
}
