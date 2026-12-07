"use client";

import { useEffect, useRef, useState } from "react";
import { StarIcon } from "@/components/StarIcon";
import { toColumns, COLUMN_WIDTH } from "@/lib/masonry";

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

  return (
    <div ref={wrapRef} className="masonry" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
      {toColumns(photos, cols, ratioOf).map((column, ci) => (
        <div className="mcol" key={ci}>
          {column.map((p) => {
            const r = ratioOf(p);
            return (
              <div key={p.id} className="jtile admin-tile">
                <a href={p.removed ? undefined : `/g/${slug}/i/${p.id}`} target="_blank" className="jbox" style={{ aspectRatio: String(r), display: "block" }}>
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
                </a>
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
  );
}
