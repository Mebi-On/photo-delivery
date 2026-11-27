import type { ItemView } from "@/lib/gallery-data";

/** The large view of one item: preview image, or a video player. */
export function MediaView({ item }: { item: Pick<ItemView, "id" | "fileName" | "kind" | "playable" | "hasThumb"> }) {
  if (item.kind === "VIDEO") {
    if (!item.playable) {
      return (
        <div>
          {item.hasThumb && <img src={`/api/media/${item.id}/preview`} alt={item.fileName} style={{ maxWidth: "100%", maxHeight: "80vh" }} />}
          <p>This video format can&apos;t play in the browser. Download it to view.</p>
        </div>
      );
    }
    return (
      <video controls preload="metadata" poster={item.hasThumb ? `/api/media/${item.id}/preview` : undefined} style={{ maxWidth: "100%", maxHeight: "80vh" }}>
        <source src={`/api/media/${item.id}/stream`} />
        Your browser can&apos;t play this video. Download it to view.
      </video>
    );
  }
  return item.hasThumb
    ? <img src={`/api/media/${item.id}/preview`} alt={item.fileName} style={{ maxWidth: "100%", maxHeight: "80vh" }} />
    : <p>[Preview is being prepared]</p>;
}
