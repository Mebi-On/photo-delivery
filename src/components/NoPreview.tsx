/** Shown when a photo has no preview: a file-type badge and a shortened name instead of a grey box. */
export function shortName(name: string, max = 22): string {
  if (name.length <= max) return name;
  const dot = name.lastIndexOf(".");
  const ext = dot > 0 ? name.slice(dot) : "";
  const base = dot > 0 ? name.slice(0, dot) : name;
  const keep = Math.max(6, max - ext.length - 1);
  return `${base.slice(0, Math.ceil(keep * 0.6))}…${base.slice(-Math.floor(keep * 0.4))}${ext}`;
}

export function NoPreview({ fileName, note, kind }: { fileName: string; note?: string; kind?: string }) {
  const ext = kind === "VIDEO" ? "VIDEO" : (fileName.split(".").pop() ?? "").toUpperCase().slice(0, 5) || "FILE";
  return (
    <div className="placeholder" title={fileName}>
      <span className="ftype">{ext}</span>
      <span className="fname">{shortName(fileName)}</span>
      {note && <span className="fnote">{note}</span>}
    </div>
  );
}
