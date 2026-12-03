import Link from "next/link";
import { listGalleriesForAdmin } from "@/lib/admin-data";
import { requireAdmin } from "@/lib/auth";
import { logout } from "./login/actions";
import { sharingInstructions } from "@/lib/drive";

export const dynamic = "force-dynamic";

export default async function AdminHome() {
  await requireAdmin();
  const galleries = await listGalleriesForAdmin();

  return (
    <main>
      <h1>Admin</h1>
      <p><Link href="/admin/galleries/new">+ New gallery</Link> · <Link href="/admin/portfolio">Portfolio</Link> · <form action={logout} style={{ display: "inline" }}><button>Log out</button></form></p>
      <p>{sharingInstructions()}</p>
      <table>
        <thead><tr><th>Gallery</th><th>Client link</th><th>Photos</th><th>Visitors</th><th>Unread comments</th><th>Expires</th><th>Status</th></tr></thead>
        <tbody>
          {galleries.map((g) => (
            <tr key={g.id}>
              <td><Link href={`/admin/galleries/${g.id}`}>{g.name}</Link></td>
              <td><a href={`/g/${g.slug}`}>/g/{g.slug}</a></td>
              <td>{g.photos}</td>
              <td>{g.visitors}</td>
              <td>{g.unread > 0 ? <strong>{g.unread}</strong> : 0}</td>
              <td>{g.expiresAt ? g.expiresAt.toLocaleDateString() : "never"}{g.expiresAt && g.expiresAt < new Date() ? " (expired)" : ""}</td>
              <td>{g.syncError ? `Sync error: ${g.syncError}` : "OK"}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {galleries.length === 0 && <p>No galleries yet.</p>}
    </main>
  );
}
