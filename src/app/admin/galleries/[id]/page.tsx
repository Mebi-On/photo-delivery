import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { galleryAdminData } from "@/lib/admin-data";
import { ActionForm } from "../../AdminForms";
import { GallerySettingsFields } from "../../GallerySettingsFields";
import { adminDeleteComment, adminReply, deleteGallery, markAllRead, resyncCollection, updateGallery } from "../../actions";

export const dynamic = "force-dynamic";

export default async function GalleryAdmin({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const data = await galleryAdminData(id);
  if (!data || data.gallery.type !== "GALLERY") notFound();
  const { gallery: g, itemById, comments, visitors, starsByVisitor, downloads, stats } = data;
  const unread = comments.filter((c) => !c.readByAdmin).length;

  return (
    <main>
      <p><Link href="/admin">Admin</Link></p>
      <h1>{g.name}</h1>
      <p>Client link: <a href={`/g/${g.slug}`}>/g/{g.slug}</a> (opening it while logged in shows an admin preview)</p>

      <section>
        <h2>Drive sync</h2>
        <p>
          {stats.live} items · {stats.removed} removed from Drive · {stats.pendingThumbs} previews pending · {stats.thumbErrors} preview errors
          <br />Last synced: {g.lastSyncedAt ? g.lastSyncedAt.toLocaleString() : "never"}
          {g.syncError && <><br /><strong>Sync error:</strong> {g.syncError}</>}
        </p>
        <form action={resyncCollection.bind(null, g.id)}><button>Resync now</button></form>
      </section>

      <section>
        <h2>Settings</h2>
        <ActionForm action={updateGallery.bind(null, g.id)} submit="Save settings">
          <GallerySettingsFields g={g} />
        </ActionForm>
      </section>

      <section>
        <h2>Comments ({unread} unread)</h2>
        {unread > 0 && <form action={markAllRead.bind(null, g.id)}><button>Mark all read</button></form>}
        {comments.length === 0 && <p>No comments yet.</p>}
        <ul>
          {comments.map((c) => {
            const item = itemById.get(c.itemId);
            return (
              <li key={c.id}>
                {!c.readByAdmin && <strong>[NEW] </strong>}
                <strong>{c.isAdmin ? "You" : `${c.authorName ?? "Former visitor"} (${c.authorEmail ?? "?"})`}</strong> on{" "}
                {item && !item.removedAt ? <a href={`/g/${g.slug}/i/${item.id}`}>{item.section ? `${item.section}/` : ""}{item.fileName}</a> : <>{item?.fileName} <em>(removed from Drive)</em></>}
                {" "}<small>{c.createdAt.toLocaleString()}</small>
                <p>{c.body}</p>
                {!c.isAdmin && (
                  <form action={adminReply.bind(null, c.itemId, g.id)}>
                    <input name="body" placeholder="Reply" size={50} required /> <button>Reply</button>
                  </form>
                )}
                <form action={adminDeleteComment.bind(null, c.id, g.id)}><button>Delete</button></form>
              </li>
            );
          })}
        </ul>
      </section>

      <section>
        <h2>Stars by person</h2>
        <p><a href={`/admin/galleries/${g.id}/stars.csv`}>Export all starred files (CSV)</a></p>
        {visitors.filter((v) => starsByVisitor.has(v.id)).map((v) => (
          <details key={v.id}>
            <summary>{v.name} ({v.email}): {starsByVisitor.get(v.id)!.length} starred · <a href={`/admin/galleries/${g.id}/stars.csv?visitor=${v.id}`}>CSV</a></summary>
            <ul>
              {starsByVisitor.get(v.id)!.map((it) => (
                <li key={it.id}>{it.section ? `${it.section}/` : ""}{it.fileName}{it.rawFileName ? ` (+ ${it.rawFileName})` : ""}{it.removedAt ? " (removed from Drive)" : ""}</li>
              ))}
            </ul>
          </details>
        ))}
        {starsByVisitor.size === 0 && <p>No stars yet.</p>}
      </section>

      <section>
        <h2>Visitors ({visitors.length})</h2>
        <table>
          <thead><tr><th>Name</th><th>Email</th><th>First visit</th><th>Last seen</th><th>Stars</th></tr></thead>
          <tbody>
            {visitors.map((v) => (
              <tr key={v.id}><td>{v.name}</td><td>{v.email}</td><td>{v.createdAt.toLocaleString()}</td><td>{v.lastSeenAt.toLocaleString()}</td><td>{v.stars}</td></tr>
            ))}
          </tbody>
        </table>
      </section>

      <section>
        <h2>Download log</h2>
        <table>
          <thead><tr><th>When</th><th>Who</th><th>Files</th><th>Format</th><th>Size</th><th>How</th></tr></thead>
          <tbody>
            {downloads.map((d) => (
              <tr key={d.id}><td>{d.createdAt.toLocaleString()}</td><td>{d.visitorName ? `${d.visitorName} (${d.visitorEmail})` : "You (admin)"}</td><td>{d.count}</td><td>{d.format}</td><td>{d.size}</td><td>{d.mode}</td></tr>
            ))}
          </tbody>
        </table>
        {downloads.length === 0 && <p>No downloads yet.</p>}
      </section>

      <section>
        <h2>Danger zone</h2>
        <form action={deleteGallery.bind(null, g.id)}>
          <button>Delete this gallery (stars, comments and logs are deleted; Drive files are untouched)</button>
        </form>
      </section>
    </main>
  );
}
