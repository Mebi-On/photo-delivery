import type { ItemView } from "@/lib/gallery-data";

/** The large view of one item: preview image, or a video player. */
export function MediaView({ item }: { item: Pick<ItemView, "id" | "fileName" | "kind" | "playable" | "hasThumb"> }) {
  if (item.kind === "VIDEO") {
    if (!item.playable) {
      return (
        <div style={{ color: "#ddd", textAlign: "center", padding: 20 }}>
          <img src={`/api/media/${item.id}/preview`} alt={item.fileName} />
          <p>This video format can&apos;t play in the browser. Download it to view.</p>
        </div>
      );
    }
    return (
      <video controls preload="metadata" poster={`/api/media/${item.id}/preview`}>
        <source src={`/api/media/${item.id}/stream`} />
        Your browser can&apos;t play this video. Download it to view.
      </video>
    );
  }
  return <img src={`/api/media/${item.id}/preview`} alt={item.fileName} />;
}
