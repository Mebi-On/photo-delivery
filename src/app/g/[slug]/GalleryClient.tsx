"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import type { ItemView } from "@/lib/gallery-data";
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
  const [, startTransition] = useTransition();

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
  const selectMany = (ids: string[], on = true) => setSelected((s) => { const n = new Set(s); ids.forEach((id) => (on ? n.add(id) : n.delete(id))); return n; });

  const star = (id: string) => {
    // optimistic update, then reconcile with the server's answer
    setItems((all) => all.map((i) => (i.id === id ? { ...i, starredByMe: !i.starredByMe, starCount: i.starCount + (i.starredByMe ? -1 : 1) } : i)));
    startTransition(async () => {
      try {
        const r = await toggleStar(slug, id);
        setItems((all) => all.map((i) => (i.id === id ? { ...i, starredByMe: r.starred, starCount: r.count } : i)));
      } catch {
        setItems((all) => all.map((i) => (i.id === id ? { ...i, starredByMe: !i.starredByMe, starCount: i.starCount + (i.starredByMe ? -1 : 1) } : i)));
        alert("Could not save your star. Please try again.");
      }
    });
  };

  const selectedItems = items.filter((i) => selected.has(i.id));
  const hasVideo = selectedItems.some((i) => i.kind === "VIDEO");
  const isConverted = !["original", "original_raw"].includes(format);

  return (
    <div>
      <fieldset>
        <legend>Selection</legend>
        <button type="button" onClick={() => selectMany(visible.map((i) => i.id))}>Select all</button>{" "}
        {showStars && <button type="button" onClick={() => selectMany(items.filter((i) => i.starredByMe).map((i) => i.id))}>Select my starred</button>}{" "}
        <button type="button" onClick={() => setSelected(new Set())}>Clear selection</button>{" "}
        {showStars && canStar && (
          <label><input type="checkbox" checked={onlyStarred} onChange={(e) => setOnlyStarred(e.target.checked)} /> Show only my starred</label>
        )}
        <p>{selected.size} selected</p>
      </fieldset>

      {downloadsEnabled && formats.length > 0 && (
        <form method="post" action={`/api/g/${slug}/download`}>
          <fieldset>
            <legend>Download selected</legend>
            {[...selected].map((id) => <input key={id} type="hidden" name="itemIds" value={id} />)}
            <label>Format{" "}
              <select name="format" value={format} onChange={(e) => setFormat(e.target.value)}>
                {formats.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
              </select>
            </label>{" "}
            {isConverted && (
              <label>Size{" "}
                <select name="size" value={size} onChange={(e) => setSize(e.target.value)}>
                  <option value="full">Full resolution</option>
                  <option value="web">Web size (2048px)</option>
                </select>
              </label>
            )}
            {!isConverted && <input type="hidden" name="size" value="full" />}{" "}
            <button disabled={selected.size === 0}>
              Download {selected.size === 1 ? "photo" : `${selected.size} files as ZIP`}
            </button>
            {hasVideo && isConverted && <p>Videos are always downloaded in their original format.</p>}
            {selected.size > 100 && isConverted && <p>Large converted downloads are prepared in the background; you will get a link when ready.</p>}
          </fieldset>
        </form>
      )}

      {sections.map((sec) => (
        <section key={sec.section || "_root"}>
          {sec.section && (
            <h2>
              {sec.section}{" "}
              <button type="button" onClick={() => selectMany(sec.items.map((i) => i.id))}>Select section</button>
            </h2>
          )}
          <ul>
            {sec.items.map((item) => (
              <li key={item.id}>
                <label>
                  <input type="checkbox" checked={selected.has(item.id)} onChange={() => toggle(item.id)} />{" "}
                </label>
                <Link href={`/g/${slug}/i/${item.id}`}>
                  {item.hasThumb
                    ? <img src={`/api/media/${item.id}/thumb`} alt={item.fileName} loading="lazy" width={160} />
                    : <span>[{item.thumbError ? "no preview" : "preparing preview"}]</span>}
                </Link>{" "}
                {item.fileName}
                {item.kind === "VIDEO" && " (video)"}
                {item.hasRaw && " (+RAW)"}
                {showStars && (
                  <>
                    {" "}
                    {canStar
                      ? <button type="button" onClick={() => star(item.id)} aria-pressed={item.starredByMe}>{item.starredByMe ? "★ Starred" : "☆ Star"}</button>
                      : null}
                    {item.starCount > 0 && <> starred by {item.starCount}</>}
                  </>
                )}
                {showComments && item.commentCount > 0 && <> · {item.commentCount} comment{item.commentCount === 1 ? "" : "s"}</>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
