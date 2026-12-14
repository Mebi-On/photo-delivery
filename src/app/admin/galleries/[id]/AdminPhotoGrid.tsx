"use client";

import { useMemo, useEffect, useRef, useState } from "react";
import { StarIcon } from "@/components/StarIcon";
import { toColumns, COLUMN_WIDTH } from "@/lib/masonry";
import { DownloadForm } from "@/components/DownloadForm";
import { useGridKeys } from "@/lib/use-grid-keys";

export interface AdminPhoto {
  id: string;
  fileName: string;
  section: string;
  kind: "IMAGE" | "HEIC" | "RAW" | "VIDEO";
  hasRaw: boolean;
  removed: boolean;
  width: number | null;
  height: number | null;
  starredBy: string[];
  comments: number;
  unread: number;
}

/** Same free-form column layout as the client gallery, with admin details on each photo. */
export function AdminPhotoGrid({ photos, slug }: { photos: AdminPhoto[]; slug: string }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(4);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const live = useMemo(() => photos.filter((p) => !p.removed), [photos]);

  // Changing the filter tab clears the selection.
  useEffect(() => setSelected(new Set()), [photos]);

  const onTileClick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && lastClicked) {
      const ids = live.map((p) => p.id);
      const [a, b] = [ids.indexOf(lastClicked), ids.indexOf(id)].sort((x, y) => x - y);
      if (a >= 0) { setSelected((s) => new Set([...s, ...ids.slice(a, b + 1)])); return; }
    }
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    setLastClicked(id);
    keysClicked(id);
  };

  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const update = () => setCols(Math.max(2, Math.round(el.clientWidth / COLUMN_WIDTH)));
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const ratioOf = (p: AdminPhoto) => ratios[p.id] ?? (p.width && p.height ? p.width / p.height : 1.5);

  const columns = useMemo(
    () => toColumns(photos, cols, ratioOf),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [photos, cols, ratios],
  );
  const order = useMemo(() => live.map((p) => p.id), [live]);
  const keySections = useMemo(() => [{ columns: columns.map((c) => c.filter((p) => !p.removed).map((p) => p.id)) }], [columns]);
  const { cursor, clicked: keysClicked } = useGridKeys({
    order, sections: keySections, selected, setSelected, lastClicked,
    onOpen: (id) => window.open(`/g/${slug}/i/${id}`, "_blank"),
  });

  return (
    <div ref={wrapRef}>
    {live.length > 0 && (
      <div className="toolbar admin-tools">
        <div className="row">
          <span className="count-pill">{selected.size} selected</span>
          <button type="button" onClick={() => setSelected(new Set(live.map((p) => p.id)))}>Select all</button>
          <button type="button" onClick={() => setSelected(new Set(live.filter((p) => p.starredBy.length).map((p) => p.id)))}>Select starred</button>
          <button type="button" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>Clear</button>
          <span className="spacer" />
          <DownloadForm slug={slug} itemIds={[...selected]} />
        </div>
        <p className="muted hint">Click or Space to select · Shift-click or Shift + arrows for a range · Enter or double-click to open · Esc to clear</p>
      </div>
    )}
    <div className="masonry" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {columns.map((column, ci) => (
        <div className="mcol" key={ci}>
          {column.map((p) => {
            const r = ratioOf(p);
            return (
              <div key={p.id} data-photo-id={p.id} tabIndex={-1} className={`jtile admin-tile${selected.has(p.id) ? " selected" : ""}${cursor === p.id ? " cursor" : ""}`}
                onClick={(e) => { if (!p.removed) onTileClick(e, p.id); }}
                onDoubleClick={() => { if (!p.removed) window.open(`/g/${slug}/i/${p.id}`, "_blank"); }}>
                <div className="jbox" style={{ aspectRatio: String(r) }}>
                  {p.removed || broken.has(p.id)
                    ? <div className="placeholder">{p.removed ? "Removed from Drive" : "No preview"}<br />{p.fileName}</div>
                    : (
                      <img src={`/api/media/${p.id}/thumb`} alt={p.fileName} loading="lazy" decoding="async"
                        ref={(im) => {
                          if (!im || !im.complete) return;
                          if (im.naturalWidth === 0) { if (!broken.has(p.id)) setBroken((b) => new Set(b).add(p.id)); return; }
                          const nr = im.naturalWidth / im.naturalHeight;
                          if (Math.abs(nr - r) > 0.01) setRatios((m) => (m[p.id] === nr ? m : { ...m, [p.id]: nr }));
                        }}
                        onLoad={(e) => {
                          const im = e.currentTarget;
                          if (im.naturalWidth && im.naturalHeight) {
                            const nr = im.naturalWidth / im.naturalHeight;
                            if (Math.abs(nr - r) > 0.01) setRatios((m) => ({ ...m, [p.id]: nr }));
                          }
                        }}
                        onError={() => setBroken((b) => new Set(b).add(p.id))} />
                    )}
                </div>
                {selected.has(p.id) && <span className="check" aria-hidden>✓</span>}
                {p.starredBy.length > 0 && <span className="admin-star" title={`Starred by ${p.starredBy.join(", ")}`}><StarIcon on /></span>}
                {p.kind === "VIDEO" && <span className="badge">▶ Video</span>}
                {p.kind !== "VIDEO" && p.hasRaw && <span className="badge">RAW</span>}
                {p.comments > 0 && <div className="meta-chips"><span className={p.unread ? "unread-chip" : ""}>💬 {p.comments}</span></div>}
                <div className="admin-caption">
                  <span className="name" title={`${p.section ? p.section + "/" : ""}${p.fileName}`}>{p.fileName}</span>
                  {p.starredBy.length > 0 && <span className="who">★ {p.starredBy.join(", ")}</span>}
                </div>
              </div>
            );
          })}
        </div>
      ))}
    </div>
    </div>
  );
}
