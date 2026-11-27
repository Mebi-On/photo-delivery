import Link from "next/link";
import { notFound } from "next/navigation";
import { getAlbum } from "@/lib/portfolio-data";
import { loadGalleryItems } from "@/lib/gallery-data";
import { groupBySection } from "@/lib/order";
import { syncIfStale } from "@/lib/sync";

export const dynamic = "force-dynamic";

export default async function AlbumPage({ params }: { params: Promise<{ album: string }> }) {
  const { album } = await params;
  const a = await getAlbum(album);
  if (!a) notFound();
  await syncIfStale(a);
  const items = await loadGalleryItems(a.id, null);
  return (
    <main>
      <p><Link href="/">Portfolio</Link></p>
      <h1>{a.name}</h1>
      {groupBySection(items).map((sec) => (
        <section key={sec.section || "_root"}>
          {sec.section && <h2>{sec.section}</h2>}
          <ul>
            {sec.items.map((it) => (
              <li key={it.id}>
                <Link href={`/p/${a.slug}/${it.id}`}>
                  {it.hasThumb ? <img src={`/api/media/${it.id}/thumb`} alt={it.fileName} loading="lazy" width={240} /> : <span>[preparing preview]</span>}
                </Link>
                {it.kind === "VIDEO" && " (video)"}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
