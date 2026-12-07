"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { ItemView } from "@/lib/gallery-data";
import { Thumb } from "@/components/Thumb";
import { toggleStar } from "./actions";

interface Props {
  slug: string;
  items: ItemView[];
  canStar: boolean;
  showStars: boolean;
  showComments: boolean;
  downloadsEnabled: boolean;
  formats: { value: string; label: string }[];
}

export function GalleryClient({ slug, items: initial, canStar, showStars, showComments, downloadsEnabled, formats }: Props) {
  const [items, setItems] = useState(initial);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [format, setFormat] = useState(formats[0]?.value ?? "original");
  const [size, setSize] = useState("full");
  const [ready, setReady] = useState(false);
  const [, startTransition] = useTransition();
  useEffect(() => setReady(true), []);

  const visible = onlyStarred ? items.filter((i) => i.starredByMe) : items;
  const sections = useMemo(() => {
    const out: { section: string; items: ItemView[] }[] = [];
    for (const it of visible) {
      const last = out[out.length - 1];
      if (last && last.section === it.section) last.items.push(it); else out.push({ section: it.section, items: [it] });
    }
    return out;
  }, [visible]);

  const toggle = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const selectMany = (ids: string[]) => setSelected((s) => new Set([...s, ...ids]));

  const flip = (id: string) => setItems((all) => all.map((i) => (i.id === id ? { ...i, starredByMe: !i.starredByMe, starCount: i.starCount + (i.starredByMe ? -1 : 1) } : i)));
  const star = (id: string) => {
    flip(id); // optimistic
    startTransition(async () => {
      try {
        const r = await toggleStar(slug, id);
        setItems((all) => all.map((i) => (i.id === id ? { ...i, starredByMe: r.starred, starCount: r.count } : i)));
      } catch {
        flip(id);
        alert("Could not save your star. Please try again.");
      }
    });
  };

  const selectedItems = items.filter((i) => selected.has(i.id));
  const hasVideo = selectedItems.some((i) => i.kind === "VIDEO");
  const isConverted = !["original", "original_raw"].includes(format);
  const myStars = items.filter((i) => i.starredByMe).length;

  return (
    <div>
      {!ready && <p className="notice">Loading… If this message stays, refresh the page.</p>}

      <div className="toolbar">
        <div className="row">
          <span className="count-pill">{selected.size} selected</span>
          <button type="button" onClick={() => selectMany(visible.map((i) => i.id))}>Select all</button>
          {showStars && canStar && <button type="button" onClick={() => selectMany(items.filter((i) => i.starredByMe).map((i) => i.id))} disabled={myStars === 0}>Select my starred ({myStars})</button>}
          <button type="button" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>Clear</button>
          {showStars && canStar && (
            <label><input type="checkbox" checked={onlyStarred} onChange={(e) => setOnlyStarred(e.target.checked)} /> Show only my starred</label>
          )}
          <span className="spacer" />
          {downloadsEnabled && formats.length > 0 && (
            <form method="post" action={`/api/g/${slug}/download`} className="row">
              {[...selected].map((id) => <input key={id} type="hidden" name="itemIds" value={id} />)}
              <select name="format" value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Format">
                {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
              {isConverted
                ? (
                  <select name="size" value={size} onChange={(e) => setSize(e.target.value)} aria-label="Size">
                    <option value="full">Full resolution</option>
                    <option value="web">Web size (2048px)</option>
                  </select>
                )
                : <input type="hidden" name="size" value="full" />}
              <button className="primary" disabled={selected.size === 0}>
                {selected.size <= 1 ? "Download" : `Download ${selected.size} as ZIP`}
              </button>
            </form>
          )}
        </div>
        {hasVideo && isConverted && <p className="muted">Videos are always downloaded in their original format.</p>}
        {selected.size > 100 && isConverted && <p className="muted">Large converted downloads are prepared in the background; you will get a link when ready.</p>}
      </div>

      {sections.map((sec) => (
        <section key={sec.section || "_root"}>
          {sec.section && (
            <div className="row">
              <h2>{sec.section}</h2>
              <button type="button" onClick={() => selectMany(sec.items.map((i) => i.id))}>Select section</button>
            </div>
          )}
          <ul className="grid">
            {sec.items.map((item) => (
              <li key={item.id} className={`tile${selected.has(item.id) ? " selected" : ""}`}>
                <Link href={`/g/${slug}/i/${item.id}`} className="thumb">
                  <Thumb id={item.id} alt={item.fileName} label={item.kind === "VIDEO" ? "Video" : undefined} />
                  {item.kind === "VIDEO" && <span className="badge">▶ Video</span>}
                  {item.kind !== "VIDEO" && item.hasRaw && <span className="badge">+RAW</span>}
                </Link>
                <label className="select" title="Select">
                  <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} aria-label={`Select ${item.fileName}`} />
                </label>
                {showStars && (canStar
                  ? (
                    <button type="button" className={`star${item.starredByMe ? " on" : ""}`} onClick={() => star(item.id)} aria-pressed={item.starredByMe} title={item.starredByMe ? "Unstar" : "Star"}>
                      <span className="icon">{item.starredByMe ? "★" : "☆"}</span>{item.starCount > 0 && item.starCount}
                    </button>
                  )
                  : item.starCount > 0 && <span className="star readonly"><span className="icon" style={{ color: "var(--star)" }}>★</span>{item.starCount}</span>)}
                <div className="caption">
                  <span className="name" title={item.fileName}>{item.fileName}</span>
                  {showComments && item.commentCount > 0 && <span title="Comments">💬 {item.commentCount}</span>}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
