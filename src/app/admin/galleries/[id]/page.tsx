import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { galleryAdminData } from "@/lib/admin-data";
import { Thumb } from "@/components/Thumb";
import { AdminBar } from "../../AdminBar";
import { ActionForm } from "../../AdminForms";
import { GallerySettingsFields } from "../../GallerySettingsFields";
import { adminDeleteComment, adminReply, deleteGallery, markAllRead, resyncCollection, updateGallery } from "../../actions";

export const dynamic = "force-dynamic";

const TABS = ["photos", "comments", "stars", "downloads", "visitors", "settings"] as const;
type Tab = (typeof TABS)[number];

export default async function GalleryAdmin({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; filter?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "photos";
  const data = await galleryAdminData(id);
  if (!data || data.gallery.type !== "GALLERY") notFound();
  const { gallery: g, itemById, comments, visitors, starsByVisitor, downloads, stats, photos } = data;
  const unread = comments.filter((c) => !c.readByAdmin).length;
  const starredPhotos = photos.filter((p) => p.starredBy.length > 0).length;
  const labels: Record<Tab, string> = {
    photos: `Photos (${stats.live})`, comments: `Comments${unread ? ` (${unread} new)` : ` (${comments.length})`}`,
    stars: `Stars (${starredPhotos})`, downloads: `Downloads (${downloads.length})`, visitors: `Visitors (${visitors.length})`, settings: "Settings",
  };

  const filter = sp.filter ?? "all";
  const shownPhotos = photos.filter((p) =>
    filter === "starred" ? p.starredBy.length > 0 && !p.removed
    : filter === "commented" ? p.comments > 0
    : filter === "removed" ? p.removed
    : !p.removed);

  return (
    <>
      <AdminBar />
      <main>
        <div className="row">
          <h1>{g.name}</h1>
          <span className="spacer" />
          <a href={`/g/${g.slug}`} target="_blank" className="btn">Preview as client ↗</a>
          <form action={resyncCollection.bind(null, g.id)}><button>Resync from Drive</button></form>
        </div>
        <p className="muted">
          Client link: <code>/g/{g.slug}</code>{g.passwordHash ? " · password protected" : " · no password"}
          {g.expiresAt && <> · expires {g.expiresAt.toLocaleDateString()}</>}
          {" · "}last synced {g.lastSyncedAt ? g.lastSyncedAt.toLocaleString() : "never"}
        </p>
        {g.syncError && <p className="notice"><strong>Sync error:</strong> {g.syncError}</p>}
        {stats.pendingThumbs > 0 && <p className="muted">{stats.pendingThumbs} previews still being prepared…</p>}

        <nav className="tabs">
          {TABS.map((t) => <Link key={t} href={`?tab=${t}`} className={t === tab ? "active" : ""}>{labels[t]}</Link>)}
        </nav>

        {tab === "photos" && (
          <>
            <div className="row" style={{ marginBottom: 12 }}>
              {[["all", "All"], ["starred", "Starred"], ["commented", "With comments"], ["removed", `Removed from Drive (${stats.removed})`]].map(([k, l]) => (
                <Link key={k} href={`?tab=photos&filter=${k}`} className={`btn${filter === k ? " primary" : ""}`}>{l}</Link>
              ))}
            </div>
            {shownPhotos.length === 0 && <p className="muted">Nothing here.</p>}
            <ul className="grid">
              {shownPhotos.map((p) => (
                <li key={p.id} className="tile">
                  {p.removed
                    ? <div className="thumb"><div className="placeholder">Removed from Drive<br />{p.fileName}</div></div>
                    : (
                      <a href={`/g/${g.slug}/i/${p.id}`} target="_blank" className="thumb">
                        <Thumb id={p.id} alt={p.fileName} label={p.kind === "VIDEO" ? "Video" : undefined} />
                        {p.kind === "VIDEO" && <span className="badge">▶ Video</span>}
                        {p.kind !== "VIDEO" && p.hasRaw && <span className="badge">+RAW</span>}
                      </a>
                    )}
                  {p.starredBy.length > 0 && (
                    <span className="star on readonly" title={`Starred by ${p.starredBy.join(", ")}`}><span className="icon">★</span>{p.starredBy.length}</span>
                  )}
                  <div className="caption">
                    <span className="name" title={`${p.section ? p.section + "/" : ""}${p.fileName}`}>{p.fileName}</span>
                    {p.comments > 0 && <span className={p.unread ? "new" : ""}>💬 {p.comments}</span>}
                  </div>
                  {p.starredBy.length > 0 && <div className="caption" style={{ paddingTop: 0 }}>★ {p.starredBy.join(", ")}</div>}
                </li>
              ))}
            </ul>
          </>
        )}

        {tab === "comments" && (
          <section>
            {unread > 0 && <form action={markAllRead.bind(null, g.id)}><button>Mark all read</button></form>}
            {comments.length === 0 && <p className="muted">No comments yet.</p>}
            {comments.map((c) => {
              const item = itemById.get(c.itemId);
              return (
                <div key={c.id} className={`comment${c.isAdmin ? " admin" : ""}`}>
                  {!c.readByAdmin && <span className="new">NEW</span>}{" "}
                  <span className="who">{c.isAdmin ? "You" : `${c.authorName ?? "Former visitor"}`}</span>{" "}
                  {!c.isAdmin && <span className="muted">{c.authorEmail}</span>} on{" "}
                  {item && !item.removedAt ? <a href={`/g/${g.slug}/i/${item.id}`} target="_blank">{item.section ? `${item.section}/` : ""}{item.fileName}</a> : <>{item?.fileName} <em>(removed from Drive)</em></>}
                  {" "}<span className="muted">{c.createdAt.toLocaleString()}</span>
                  <p>{c.body}</p>
                  <div className="row">
                    {!c.isAdmin && (
                      <form action={adminReply.bind(null, c.itemId, g.id)} className="row">
                        <input name="body" placeholder="Reply" size={40} required /> <button>Reply</button>
                      </form>
                    )}
                    <form action={adminDeleteComment.bind(null, c.id, g.id)}><button className="danger">Delete</button></form>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {tab === "stars" && (
          <section>
            <p><a href={`/admin/galleries/${g.id}/stars.csv`} className="btn">Export all starred files (CSV)</a></p>
            {starsByVisitor.size === 0 && <p className="muted">No stars yet.</p>}
            {visitors.filter((v) => starsByVisitor.has(v.id)).map((v) => (
              <details key={v.id} open>
                <summary><strong>{v.name}</strong> <span className="muted">{v.email}</span>: {starsByVisitor.get(v.id)!.length} starred · <a href={`/admin/galleries/${g.id}/stars.csv?visitor=${v.id}`}>CSV</a></summary>
                <ul className="grid" style={{ margin: "10px 0 20px" }}>
                  {starsByVisitor.get(v.id)!.map((it) => (
                    <li key={it.id} className="tile">
                      {it.removedAt ? <div className="thumb"><div className="placeholder">Removed from Drive</div></div> : <span className="thumb"><Thumb id={it.id} alt={it.fileName} /></span>}
                      <div className="caption"><span className="name">{it.section ? `${it.section}/` : ""}{it.fileName}{it.rawFileName ? ` + ${it.rawFileName}` : ""}</span></div>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </section>
        )}

        {tab === "downloads" && (
          downloads.length === 0 ? <p className="muted">No downloads yet.</p> : (
            <table>
              <thead><tr><th>When</th><th>Who</th><th>Files</th><th>Format</th><th>Size</th><th>How</th></tr></thead>
              <tbody>
                {downloads.map((d) => (
                  <tr key={d.id}><td>{d.createdAt.toLocaleString()}</td><td>{d.visitorName ? `${d.visitorName} (${d.visitorEmail})` : "You (admin)"}</td><td>{d.count}</td><td>{d.format}</td><td>{d.size}</td><td>{d.mode}</td></tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "visitors" && (
          visitors.length === 0 ? <p className="muted">No visitors yet.</p> : (
            <table>
              <thead><tr><th>Name</th><th>Email</th><th>First visit</th><th>Last seen</th><th>Stars</th></tr></thead>
              <tbody>
                {visitors.map((v) => (
                  <tr key={v.id}><td>{v.name}</td><td>{v.email}</td><td>{v.createdAt.toLocaleString()}</td><td>{v.lastSeenAt.toLocaleString()}</td><td>{v.stars}</td></tr>
                ))}
              </tbody>
            </table>
          )
        )}

        {tab === "settings" && (
          <>
            <ActionForm action={updateGallery.bind(null, g.id)} submit="Save settings">
              <GallerySettingsFields g={g} />
            </ActionForm>
            <h2>Danger zone</h2>
            <form action={deleteGallery.bind(null, g.id)}>
              <button className="danger">Delete this gallery</button>{" "}
              <span className="muted">Stars, comments and logs are deleted. Drive files are untouched.</span>
            </form>
          </>
        )}
      </main>
    </>
  );
}
