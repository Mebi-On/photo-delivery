import { AdminBar } from "../AdminBar";
import { and, eq, isNull } from "drizzle-orm";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { listAlbums } from "@/lib/portfolio-data";
import { sortItems } from "@/lib/order";
import { PORTFOLIO_SETTING } from "@/lib/sync";
import { ActionForm } from "../AdminForms";
import { resyncPortfolio, setPortfolioFolder, updateAlbums } from "../actions";
import { SubmitButton } from "@/components/SubmitButton";

export const dynamic = "force-dynamic";

export default async function PortfolioAdmin() {
  await requireAdmin();
  const setting = await db.query.settings.findFirst({ where: eq(schema.settings.key, PORTFOLIO_SETTING) });
  const albums = await listAlbums();
  const itemsByAlbum = await Promise.all(albums.map(async (a) =>
    sortItems(await db.select({ id: schema.mediaItems.id, section: schema.mediaItems.section, fileName: schema.mediaItems.fileName })
      .from(schema.mediaItems).where(and(eq(schema.mediaItems.collectionId, a.id), isNull(schema.mediaItems.removedAt))))));

  return (
    <>
    <AdminBar />
    <main>
      <h1>Portfolio</h1>
      <p className="muted">Each subfolder of your portfolio folder becomes a public album (view only).</p>
      <ActionForm action={setPortfolioFolder} submit="Save portfolio folder">
        <p><label>Portfolio Drive folder link <input name="folder" size={70} placeholder={setting ? `current: ${setting.value}` : "https://drive.google.com/drive/folders/…"} required /></label></p>
      </ActionForm>
      {setting && <form action={resyncPortfolio}><SubmitButton pendingText="Syncing…">Resync albums now</SubmitButton></form>}

      <h2>Albums</h2>
      {albums.length === 0 ? <p>No albums yet.</p> : (
        <form action={updateAlbums}>
          <div className="table-scroll"><table>
            <thead><tr><th>Order</th><th>Album</th><th>Items</th><th>Cover</th><th>Last synced</th></tr></thead>
            <tbody>
              {albums.map((a, i) => (
                <tr key={a.id}>
                  <td><input type="number" name={`order_${a.id}`} defaultValue={a.sortOrder} style={{ width: 60 }} /></td>
                  <td><a href={`/p/${a.slug}`}>{a.name}</a>{a.syncError && <> (sync error: {a.syncError})</>}</td>
                  <td>{itemsByAlbum[i].length}</td>
                  <td>
                    <select name={`cover_${a.id}`} defaultValue={a.coverItemId ?? ""}>
                      <option value="">First photo</option>
                      {itemsByAlbum[i].map((it) => <option key={it.id} value={it.id}>{it.section ? `${it.section}/` : ""}{it.fileName}</option>)}
                    </select>
                  </td>
                  <td>{a.lastSyncedAt?.toLocaleString() ?? "never"}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
          <SubmitButton pendingText="Saving…">Save order and covers</SubmitButton>
        </form>
      )}
    </main>
    </>
  );
}
