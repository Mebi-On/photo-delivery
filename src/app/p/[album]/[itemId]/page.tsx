import Link from "next/link";
import { notFound } from "next/navigation";
import { getAlbum } from "@/lib/portfolio-data";
import { loadGalleryItems } from "@/lib/gallery-data";
import { MediaView } from "@/components/MediaView";
import { KeyNav } from "@/components/KeyNav";

export const dynamic = "force-dynamic";

export default async function AlbumViewer({ params }: { params: Promise<{ album: string; itemId: string }> }) {
  const { album, itemId } = await params;
  const a = await getAlbum(album);
  if (!a) notFound();
  const items = await loadGalleryItems(a.id, null);
  const idx = items.findIndex((i) => i.id === itemId);
  if (idx === -1) notFound();
  const prev = idx > 0 ? `/p/${album}/${items[idx - 1].id}` : undefined;
  const next = idx < items.length - 1 ? `/p/${album}/${items[idx + 1].id}` : undefined;
  return (
    <main>
      <KeyNav prev={prev} next={next} back={`/p/${album}`} />
      <p>
        <Link href={`/p/${album}`}>{a.name}</Link> ·{" "}
        {prev ? <Link href={prev}>← Previous</Link> : "← Previous"} · {next ? <Link href={next}>Next →</Link> : "Next →"} · {idx + 1} of {items.length}
      </p>
      <div className="viewer" style={{ gridTemplateColumns: "1fr" }}><div className="media"><MediaView item={items[idx]} /></div></div>
    </main>
  );
}
