import Link from "next/link";
import { listGalleriesForAdmin } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import { AdminBar } from "./AdminBar";
import { sharingInstructions } from "@/lib/drive";

export const dynamic = "force-dynamic";

export default async function AdminHome() {
  await requireAdmin();
  const galleries = await listGalleriesForAdmin();

  return (
    <>
    <AdminBar />
    <main>
      <div className="row"><h1>Galleries</h1><span className="spacer" /><Link href="/admin/galleries/new" className="btn primary">+ New gallery</Link></div>
      <p className="muted">{sharingInstructions()}</p>
      <div className="table-scroll"><table>
        <thead><tr><th>Gallery</th><th>Client link</th><th>Photos</th><th>Visitors</th><th>Unread comments</th><th>Expires</th><th>Status</th></tr></thead>
        <tbody>
          {galleries.map((g) => (
            <tr key={g.id}>
              <td><Link href={`/admin/galleries/${g.id}`}>{g.name}</Link></td>
              <td><a href={`/g/${g.slug}`}>/g/{g.slug}</a></td>
              <td>{g.photos}</td>
              <td>{g.visitors}</td>
              <td>{g.unread > 0 ? <span className="new">{g.unread} new</span> : 0}</td>
              <td>{g.expiresAt ? g.expiresAt.toLocaleDateString() : "never"}{g.expiresAt && g.expiresAt < new Date() ? " (expired)" : ""}</td>
              <td>{g.syncError ? <span className="error">Sync error: {g.syncError}</span> : "OK"}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      {galleries.length === 0 && <p>No galleries yet.</p>}
    </main>
    </>
  );
}
