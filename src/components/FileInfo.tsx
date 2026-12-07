import type { ItemView } from "@/lib/gallery-data";

export function formatBytes(n: number | null | undefined): string {
  if (!n) return "—";
  const u = ["B", "KB", "MB", "GB"];
  let i = 0, v = n;
  while (v >= 1024 && i < u.length - 1) { v /= 1024; i++; }
  return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
}

const KIND_LABEL = { IMAGE: "Image", HEIC: "HEIC image", RAW: "RAW image", VIDEO: "Video" } as const;

/** Name, type, size, dimensions, date: like Drive's "File information". */
export function FileInfo({ item }: { item: ItemView }) {
  const date = item.modifiedTime ? new Date(item.modifiedTime) : null;
  return (
    <dl className="fileinfo">
      <dt>Name</dt><dd>{item.fileName}</dd>
      <dt>Type</dt><dd>{KIND_LABEL[item.kind]}{item.mimeType ? ` (${item.mimeType})` : ""}</dd>
      <dt>Size</dt><dd>{formatBytes(item.size)}</dd>
      {item.width && item.height && item.kind !== "VIDEO" && <><dt>Preview size</dt><dd>{item.width} × {item.height}</dd></>}
      {date && !isNaN(date.getTime()) && <><dt>Modified</dt><dd>{date.toLocaleString()}</dd></>}
      {item.section && <><dt>Folder</dt><dd>{item.section}</dd></>}
      {item.rawFileName && <><dt>RAW file</dt><dd>{item.rawFileName} ({formatBytes(item.rawSize)})</dd></>}
    </dl>
  );
}
