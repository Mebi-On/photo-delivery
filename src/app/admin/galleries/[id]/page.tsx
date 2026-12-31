import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth";
import { galleryAdminData } from "@/lib/admin-data";
import { Thumb } from "@/components/Thumb";
import { AdminBar } from "../../AdminBar";
import { AdminPhotoGrid } from "./AdminPhotoGrid";
import { FolderChip } from "./FolderChip";
import { PeoplePanel } from "./PeoplePanel";
import { SyncReportView } from "./SyncReportView";
import { ResyncButton } from "./ResyncButton";
import { listPeople, scanStats } from "@/lib/people";
import { DownloadForm } from "@/components/DownloadForm";
import { ActionForm } from "../../AdminForms";
import { GallerySettingsFields } from "../../GallerySettingsFields";
import { adminDeleteComment, adminReply, deleteGallery, markAllRead, updateGallery } from "../../actions";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

const TABS = ["photos", "people", "comments", "stars", "downloads", "visitors", "settings"] as const;
type Tab = (typeof TABS)[number];

export default async function GalleryAdmin({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ tab?: string; filter?: string; scan?: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const tab: Tab = (TABS as readonly string[]).includes(sp.tab ?? "") ? (sp.tab as Tab) : "photos";
  const data = await galleryAdminData(id);
  if (!data || data.gallery.type !== "GALLERY") notFound();
  const { gallery: g, itemById, comments, visitors, starsByVisitor, downloads, stats, photos, folders } = data;
  const faceStats = await scanStats(g.id);
  const people = tab === "people" ? await listPeople(g.id) : [];
  const unread = comments.filter((c) => !c.readByAdmin).length;
  const starredPhotos = photos.filter((p) => p.starredBy.length > 0 && !p.removed).length;
  const allStarredIds = photos.filter((p) => p.starredBy.length > 0 && !p.removed).map((p) => p.id);
  const labels: Record<Tab, string> = {
    photos: `Photos (${stats.live})`, people: "People", comments: `Comments${unread ? ` (${unread} new)` : ` (${comments.length})`}`,
    stars: `Stars (${starredPhotos})`, downloads: `Downloads (${downloads.length})`, visitors: `Visitors (${visitors.length})`, settings: "Settings",
  };

  const filter = sp.filter ?? "all";
  const activeFolder = filter.startsWith("folder:") ? folders.find((f) => f.id === filter.slice(7)) ?? null : null;
  const shownPhotos = photos.filter((p) =>
    activeFolder ? !p.removed && p.folders.includes(activeFolder.id)
    : filter === "starred" ? p.starredBy.length > 0 && !p.removed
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
          <ResyncButton galleryId={g.id} />
        </div>
        <p className="muted">
          Client link: <code>/g/{g.slug}</code>{g.passwordHash ? " · password protected" : " · no password"}
          {g.expiresAt && <> · expires {g.expiresAt.toLocaleDateString()}</>}
          {" · "}last synced {g.lastSyncedAt ? g.lastSyncedAt.toLocaleString() : "never"}
        </p>
        {g.syncError && <p className="notice"><strong>Sync error:</strong> {g.syncError}</p>}
        <SyncReportView report={g.syncReport ?? null} />
        {faceStats.scanned > 0 && faceStats.pending > 0 && tab !== "people" && (
          <p className="notice">{faceStats.pending} new {faceStats.pending === 1 ? "photo hasn't" : "photos haven't"} been scanned for faces · <Link href="?tab=people&scan=1">Scan now</Link></p>
        )}
        {stats.pendingThumbs > 0 && <p className="muted">{stats.pendingThumbs} previews still being prepared…</p>}

        <nav className="tabs">
          {TABS.map((t) => <Link key={t} href={`?tab=${t}`} className={t === tab ? "active" : ""}>{labels[t]}</Link>)}
        </nav>

        {tab === "photos" && (
          <>
            <div className="row chips" style={{ marginBottom: 12 }}>
              {[["all", "All"], ["starred", "Starred"], ["commented", "With comments"], ["removed", `Removed from Drive (${stats.removed})`]].map(([k, l]) => (
                <Link key={k} href={`?tab=photos&filter=${k}`} className={`btn${filter === k ? " primary" : ""}`}>{l}</Link>
              ))}
              {folders.map((f) => <FolderChip key={f.id} folder={f} slug={g.slug} active={activeFolder?.id === f.id} />)}
            </div>
            {shownPhotos.length === 0 && <p className="muted">Nothing here.</p>}
            <AdminPhotoGrid photos={shownPhotos} slug={g.slug} galleryId={g.id}
              folders={folders.map((f) => ({ id: f.id, name: f.name }))} activeFolderId={activeFolder?.id ?? null} />
          </>
        )}

        {tab === "people" && (
          <PeoplePanel galleryId={g.id} people={people} stats={faceStats} autoScan={sp.scan === "1"}
            folders={folders.map((f) => ({ id: f.id, name: f.name, kind: f.kind, shareToken: f.shareToken, sharePassword: f.sharePassword, itemIds: f.itemIds }))} />
        )}

        {tab === "comments" && (
          <section>
            {unread > 0 && <form action={markAllRead.bind(null, g.id)}><SubmitButton>Mark all read</SubmitButton></form>}
            {comments.length === 0 && <p className="muted">No comments yet.</p>}
            {comments.map((c) => {
              const item = itemById.get(c.itemId);
              return (
                <div key={c.id} className={`comment${c.isAdmin ? " admin" : ""}`}>
                  {!c.readByAdmin && <span className="new">NEW</span>}{" "}
                  <span className="who">{c.isAdmin ? "You" : c.authorName ?? "Former visitor"}</span>{" "}
                  {!c.isAdmin && <span className="muted">{c.authorEmail}</span>} on{" "}
                  {item && !item.removedAt ? <a href={`/g/${g.slug}/i/${item.id}`} target="_blank">{item.section ? `${item.section}/` : ""}{item.fileName}</a> : <>{item?.fileName} <em>(removed from Drive)</em></>}
                  {" "}<span className="muted">{c.createdAt.toLocaleString()}</span>
                  <p>{c.body}</p>
                  <div className="row">
                    {!c.isAdmin && (
                      <form action={adminReply.bind(null, c.itemId, g.id)} className="row">
                        <input name="body" placeholder="Reply" size={40} required /> <SubmitButton pendingText="Sending…">Reply</SubmitButton>
                      </form>
                    )}
                    <form action={adminDeleteComment.bind(null, c.id, g.id)}><SubmitButton className="danger" pendingText="Deleting…">Delete</SubmitButton></form>
                  </div>
                </div>
              );
            })}
          </section>
        )}

        {tab === "stars" && (
          <section>
            {starsByVisitor.size === 0 ? <p className="muted">No stars yet.</p> : (
              <div className="row" style={{ marginBottom: 16 }}>
                <strong>All starred photos ({allStarredIds.length})</strong>
                <DownloadForm slug={g.slug} itemIds={allStarredIds} label={`Download all starred (${allStarredIds.length}) as ZIP`} />
                <a href={`/admin/galleries/${g.id}/stars.csv`} className="muted">or the list as CSV</a>
              </div>
            )}
            {visitors.filter((v) => starsByVisitor.has(v.id)).map((v) => {
              const theirs = starsByVisitor.get(v.id)!;
              return (
                <details key={v.id} open>
                  <summary><strong>{v.label}</strong>{v.email && !v.email.endsWith("@admin.local") && <span className="muted"> {v.email}</span>}: {theirs.length} starred</summary>
                  <div className="row" style={{ margin: "8px 0" }}>
                    <DownloadForm slug={g.slug} itemIds={theirs.map((t) => t.id)} label={`Download ${v.label}'s starred as ZIP`} />
                    <a href={`/admin/galleries/${g.id}/stars.csv?visitor=${v.id}`} className="muted">list as CSV</a>
                  </div>
                  <ul className="grid" style={{ margin: "10px 0 20px" }}>
                    {theirs.map((it) => (
                      <li key={it.id} className="tile">
                        <span className="thumb"><Thumb id={it.id} alt={it.fileName} /></span>
                        <div className="caption"><span className="name">{it.section ? `${it.section}/` : ""}{it.fileName}{it.rawFileName ? ` + ${it.rawFileName}` : ""}</span></div>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </section>
        )}

        {tab === "downloads" && (
          downloads.length === 0 ? <p className="muted">No downloads yet.</p> : (
            <div className="table-scroll"><table>
              <thead><tr><th>When</th><th>Who</th><th>Files</th><th>Format</th><th>Size</th><th>How</th></tr></thead>
              <tbody>
                {downloads.map((d) => (
                  <tr key={d.id}><td>{d.createdAt.toLocaleString()}</td><td>{d.visitorName ?? "You (admin)"}{d.visitorEmail && !d.visitorEmail.endsWith("@admin.local") ? ` (${d.visitorEmail})` : ""}</td><td>{d.count}</td><td>{d.format}</td><td>{d.size}</td><td>{d.mode}</td></tr>
                ))}
              </tbody>
            </table></div>
          )
        )}

        {tab === "visitors" && (
          visitors.length === 0 ? <p className="muted">No visitors yet.</p> : (
            <div className="table-scroll"><table>
              <thead><tr><th>Visitor</th><th>First visit</th><th>Last seen</th><th>Stars</th></tr></thead>
              <tbody>
                {visitors.map((v) => (
                  <tr key={v.id}><td>{v.label}{v.email && !v.email.endsWith("@admin.local") && <span className="muted"> · {v.email}</span>}</td><td>{v.createdAt.toLocaleString()}</td><td>{v.lastSeenAt.toLocaleString()}</td><td>{v.stars}</td></tr>
                ))}
              </tbody>
            </table></div>
          )
        )}

        {tab === "settings" && (
          <>
            <ActionForm action={updateGallery.bind(null, g.id)} submit="Save settings">
              <GallerySettingsFields g={g} />
            </ActionForm>
            <h2>Danger zone</h2>
            <form action={deleteGallery.bind(null, g.id)}>
              <SubmitButton className="danger" pendingText="Deleting…">Delete this gallery</SubmitButton>{" "}
              <span className="muted">Stars, comments and logs are deleted. Drive files are untouched.</span>
            </form>
          </>
        )}
      </main>
    </>
  );
}
