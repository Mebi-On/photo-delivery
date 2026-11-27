import Link from "next/link";
import { desc, eq, sql } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { serviceAccountEmail } from "@/lib/drive";

export const dynamic = "force-dynamic";

export default async function AdminHome() {
  await requireAdmin();
  const galleries = await db.select({
    id: schema.collections.id, name: schema.collections.name, slug: schema.collections.slug,
    expiresAt: schema.collections.expiresAt, syncError: schema.collections.syncError,
    photos: sql<number>`(select count(*)::int from media_items m where m.collection_id = ${schema.collections.id} and m.removed_at is null)`,
    visitors: sql<number>`(select count(*)::int from visitors v where v.collection_id = ${schema.collections.id})`,
    unread: sql<number>`(select count(*)::int from comments c join media_items m on m.id = c.item_id where m.collection_id = ${schema.collections.id} and not c.read_by_admin)`,
  }).from(schema.collections).where(eq(schema.collections.type, "GALLERY")).orderBy(desc(schema.collections.createdAt));
  const email = serviceAccountEmail();

  return (
    <main>
      <h1>Admin</h1>
      <p><Link href="/admin/galleries/new">+ New gallery</Link> · <Link href="/admin/portfolio">Portfolio</Link> · <Link href="/admin/login">Account</Link></p>
      <p>Share Drive folders (as Viewer) with: <code>{email ?? "service account not configured — see SETUP.md"}</code></p>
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
