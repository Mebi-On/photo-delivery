import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getGalleryContext } from "@/lib/access";
import { loadComments, loadGalleryItems } from "@/lib/gallery-data";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import { MediaView } from "@/components/MediaView";
import { KeyNav } from "@/components/KeyNav";
import { StarButton } from "./StarButton";
import { addComment, deleteComment, editComment } from "../../actions";

export const dynamic = "force-dynamic";

export default async function ViewerPage({ params }: { params: Promise<{ slug: string; itemId: string }> }) {
  const { slug, itemId } = await params;
  const ctx = await getGalleryContext(slug);
  if (ctx.state === "not_found" || !ctx.gallery) notFound();
  if (ctx.state !== "ok") redirect(`/g/${slug}`);
  const g = ctx.gallery;

  const items = await loadGalleryItems(g.id, ctx.visitor?.id ?? null);
  const idx = items.findIndex((i) => i.id === itemId);
  if (idx === -1) notFound();
  const item = items[idx];
  const prev = idx > 0 ? `/g/${slug}/i/${items[idx - 1].id}` : undefined;
  const next = idx < items.length - 1 ? `/g/${slug}/i/${items[idx + 1].id}` : undefined;
  const comments = g.commentsEnabled || ctx.admin ? await loadComments(item.id) : [];
  const formats = (ctx.admin ? [...FORMATS] : FORMATS.filter((f) => g.allowedFormats.includes(f)))
    .filter((f) => item.kind !== "VIDEO" || f === "original")
    .filter((f) => f !== "original_raw" || item.hasRaw || item.kind === "RAW");

  return (
    <main>
      <KeyNav prev={prev} next={next} back={`/g/${slug}`} />
      <p>
        <Link href={`/g/${slug}`}>Back to gallery</Link> ·{" "}
        {prev ? <Link href={prev}>← Previous</Link> : "← Previous"} ·{" "}
        {next ? <Link href={next}>Next →</Link> : "Next →"} · {idx + 1} of {items.length}
      </p>
      <h1>{item.fileName}</h1>
      {item.section && <p>Section: {item.section}</p>}

      <MediaView item={item} />

      {g.starsEnabled && (
        <p><StarButton slug={slug} itemId={item.id} starred={item.starredByMe} count={item.starCount} canStar={!!ctx.visitor} /></p>
      )}

      {(g.downloadsEnabled || ctx.admin) && formats.length > 0 && (
        <form method="post" action={`/api/g/${slug}/download`}>
          <input type="hidden" name="itemIds" value={item.id} />
          <label>Format <select name="format">{formats.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}</select></label>{" "}
          {item.kind !== "VIDEO" && (
            <label>Size (converted formats) <select name="size"><option value="full">Full resolution</option><option value="web">Web size (2048px)</option></select></label>
          )}{" "}
          <button>Download</button>
        </form>
      )}

      {(g.commentsEnabled || ctx.admin) && (
        <section>
          <h2>Comments</h2>
          {comments.length === 0 && <p>No comments yet.</p>}
          <ul>
            {comments.map((c) => {
              const mine = ctx.visitor ? c.visitorId === ctx.visitor.id : ctx.admin && c.isAdmin;
              return (
                <li key={c.id}>
                  <strong>{c.isAdmin ? "Photographer" : c.authorName ?? "Former visitor"}</strong>{" "}
                  <small>{c.createdAt.toLocaleString()}{c.editedAt ? " (edited)" : ""}</small>
                  <p>{c.body}</p>
                  {mine && (
                    <details>
                      <summary>Edit</summary>
                      <form action={editComment.bind(null, slug, c.id)}>
                        <textarea name="body" defaultValue={c.body} required rows={3} cols={50} />
                        <button>Save</button>
                      </form>
                    </details>
                  )}
                  {(mine || ctx.admin) && (
                    <form action={deleteComment.bind(null, slug, c.id)}><button>Delete</button></form>
                  )}
                </li>
              );
            })}
          </ul>
          {(g.commentsEnabled || ctx.admin) && (
            <form action={addComment.bind(null, slug, item.id)}>
              <p><textarea name="body" required rows={3} cols={50} placeholder={ctx.visitor ? "Add a comment" : "Reply as the photographer"} /></p>
              <button>Post comment</button>
            </form>
          )}
        </section>
      )}
    </main>
  );
}
