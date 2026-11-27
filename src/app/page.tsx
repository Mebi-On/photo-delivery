import Link from "next/link";
import { listAlbums } from "@/lib/portfolio-data";
import { db, schema } from "@/db";
import { and, eq, isNull, isNotNull, asc } from "drizzle-orm";

export const dynamic = "force-dynamic";

async function coverFor(albumId: string, coverItemId: string | null): Promise<string | null> {
  if (coverItemId) return coverItemId;
  const first = await db.query.mediaItems.findFirst({
    where: and(eq(schema.mediaItems.collectionId, albumId), isNull(schema.mediaItems.removedAt), isNotNull(schema.mediaItems.thumbKey)),
    orderBy: [asc(schema.mediaItems.section), asc(schema.mediaItems.fileName)],
    columns: { id: true },
  });
  return first?.id ?? null;
}

export default async function PortfolioHome() {
  const albums = await listAlbums();
  const covers = await Promise.all(albums.map((a) => coverFor(a.id, a.coverItemId)));
  return (
    <main>
      <h1>Portfolio</h1>
      {albums.length === 0 && <p>No albums yet.</p>}
      <ul>
        {albums.map((a, i) => (
          <li key={a.id}>
            <Link href={`/p/${a.slug}`}>
              {covers[i] && <img src={`/api/media/${covers[i]}/thumb`} alt="" width={240} />}
              <div>{a.name}</div>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
