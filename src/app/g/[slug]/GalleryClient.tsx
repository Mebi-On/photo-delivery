"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { ItemView } from "@/lib/gallery-data";
import { FileInfo } from "@/components/FileInfo";
import { useStarSync } from "@/lib/use-stars";
import { StarIcon } from "@/components/StarIcon";
import { toColumns, COLUMN_WIDTH } from "@/lib/masonry";
import { useGridKeys } from "@/lib/use-grid-keys";
import { useTouchMode } from "@/lib/use-touch";

interface Props {
  slug: string;
  items: ItemView[];
  canStar: boolean;
  showStars: boolean;
  showComments: boolean;
  downloadsEnabled: boolean;
  formats: { value: string; label: string }[];
  /** Max photos per converted download when there's no background worker (null = no limit). */
  convertLimit: number | null;
  /** Folders the photographer chose to show, as tabs. */
  folders: { id: string; name: string; itemIds: string[] }[];
  initialFolder: string | null;
}

export function GalleryClient({ slug, items: initial, canStar, showStars, showComments, downloadsEnabled, formats, convertLimit, folders, initialFolder }: Props) {
  const router = useRouter();
  const [items, setItems] = useState(initial);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [lastClicked, setLastClicked] = useState<string | null>(null);
  const [onlyStarred, setOnlyStarred] = useState(false);
  const [format, setFormat] = useState(formats[0]?.value ?? "original");
  const [size, setSize] = useState("full");
  const [ready, setReady] = useState(false);
  const [infoFor, setInfoFor] = useState<string | null>(null);
  const [ratios, setRatios] = useState<Record<string, number>>({});
  const [broken, setBroken] = useState<Set<string>>(new Set());
  const [cols, setCols] = useState(4);
  const wrapRef = useRef<HTMLDivElement>(null);
  const touch = useTouchMode();
  const [selectMode, setSelectMode] = useState(false); // touch: taps select instead of open
  const [menuOpen, setMenuOpen] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const press = useRef<{ timer: ReturnType<typeof setTimeout> | null; x: number; y: number; fired: boolean }>({ timer: null, x: 0, y: 0, fired: false });
  useEffect(() => setReady(true), []);

  // Number of columns follows the window width.
  useEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    // Phones 2 columns, tablets 3, desktops 4 or more.
    const update = () => {
      const w = el.clientWidth;
      setCols(w < 600 ? 2 : w < 1000 ? 3 : Math.max(4, Math.round(w / COLUMN_WIDTH)));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Close the ⋯ menu when tapping elsewhere.
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".more-menu")) setMenuOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [menuOpen]);

  // Close the info panel when clicking elsewhere.
  useEffect(() => {
    if (!infoFor) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(".info-pop, .info-btn")) setInfoFor(null); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [infoFor]);

  const [folderId, setFolderId] = useState<string | null>(folders.some((f) => f.id === initialFolder) ? initialFolder : null);
  const folderSet = useMemo(() => {
    const f = folders.find((x) => x.id === folderId);
    return f ? new Set(f.itemIds) : null;
  }, [folders, folderId]);
  const pickFolder = (id: string | null) => {
    setFolderId(id);
    setSelected(new Set());
    const url = new URL(window.location.href);
    if (id) url.searchParams.set("f", id); else url.searchParams.delete("f");
    window.history.replaceState(null, "", url); // shareable link to the tab
  };
  const visible = items.filter((i) => (!folderSet || folderSet.has(i.id)) && (!onlyStarred || i.starredByMe));
  const sections = useMemo(() => {
    const out: { section: string; items: ItemView[] }[] = [];
    for (const it of visible) {
      const last = out[out.length - 1];
      if (last && last.section === it.section) last.items.push(it); else out.push({ section: it.section, items: [it] });
    }
    return out;
  }, [visible]);

  const ratioOf = (it: ItemView) => ratios[it.id] ?? (it.width && it.height ? it.width / it.height : 1.5);

  /** Click selects; Shift-click selects everything between this and the last click. */
  const onTileClick = (e: React.MouseEvent, id: string) => {
    if (e.shiftKey && lastClicked) {
      const ids = visible.map((i) => i.id);
      const [a, b] = [ids.indexOf(lastClicked), ids.indexOf(id)].sort((x, y) => x - y);
      if (a >= 0) { setSelected((s) => new Set([...s, ...ids.slice(a, b + 1)])); return; }
    }
    setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
    setLastClicked(id);
    keysClicked(id);
  };
  const open = (id: string) => router.push(`/g/${slug}/i/${id}`);
  const toggleOne = (id: string) => setSelected((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });

  /** Touch: tap opens (or selects in selection mode); long-press starts selection mode. */
  const onPointerDown = (e: React.PointerEvent, id: string) => {
    if (e.pointerType !== "touch") return;
    const p = press.current;
    p.fired = false; p.x = e.clientX; p.y = e.clientY;
    if (p.timer) clearTimeout(p.timer);
    p.timer = setTimeout(() => {
      p.fired = true;
      setSelectMode(true);
      setSelected((s) => new Set(s).add(id));
      navigator.vibrate?.(10);
    }, 450);
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (p.timer && Math.hypot(e.clientX - p.x, e.clientY - p.y) > 10) { clearTimeout(p.timer); p.timer = null; } // scrolling, not a press
  };
  const endPress = () => { const p = press.current; if (p.timer) { clearTimeout(p.timer); p.timer = null; } };
  const onTap = (e: React.MouseEvent, id: string) => {
    if (press.current.fired) { press.current.fired = false; return; } // the long-press already handled it
    if (!touch) return onTileClick(e, id);
    if (selectMode) toggleOne(id); else open(id);
  };
  const finishSelecting = () => { setSelectMode(false); setSelected(new Set()); setSheetOpen(false); };
  const selectMany = (ids: string[]) => setSelected((s) => new Set([...s, ...ids]));

  // Stars: the screen shows the wanted value at once; the server's counts only fill in "starred by N".
  const onSaved = useCallback((counts: Record<string, number>) => {
    setItems((all) => all.map((i) => (i.id in counts ? { ...i, starCount: counts[i.id] } : i)));
  }, []);
  const onFailed = useCallback((ids: string[], wanted: boolean) => {
    const failed = new Set(ids);
    setItems((all) => all.map((i) => (failed.has(i.id) && i.starredByMe === wanted ? { ...i, starredByMe: !wanted, starCount: i.starCount + (wanted ? -1 : 1) } : i)));
    alert("Could not save your stars. Please check your connection and try again.");
  }, []);
  const requestStars = useStarSync(slug, onSaved, onFailed);

  const applyStars = (ids: string[], on: boolean) => {
    const target = new Set(ids);
    setItems((all) => all.map((i) => (target.has(i.id) && i.starredByMe !== on ? { ...i, starredByMe: on, starCount: Math.max(0, i.starCount + (on ? 1 : -1)) } : i)));
    requestStars(ids, on);
  };
  /** Clicking the star on a selected photo stars the whole selection. */
  const star = (id: string) => {
    const item = items.find((i) => i.id === id)!;
    const ids = selected.has(id) && selected.size > 1 ? [...selected] : [id];
    applyStars(ids, !item.starredByMe);
  };

  const selectedItems = items.filter((i) => selected.has(i.id));
  const hasVideo = selectedItems.some((i) => i.kind === "VIDEO");
  const isConverted = !["original", "original_raw"].includes(format);
  const myStars = items.filter((i) => i.starredByMe).length;
  const convertCount = selectedItems.filter((i) => i.kind !== "VIDEO").length;
  const overLimit = isConverted && convertLimit !== null && convertCount > convertLimit;

  // The on-screen layout, shared by the drawing below and the arrow keys.
  const layout = useMemo(
    () => sections.map((sec) => ({ section: sec.section, items: sec.items, columns: toColumns(sec.items, cols, ratioOf) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sections, cols, ratios],
  );
  const keySections = useMemo(() => layout.map((l) => ({ columns: l.columns.map((c) => c.map((i) => i.id)) })), [layout]);
  const order = useMemo(() => visible.map((i) => i.id), [visible]);
  const { cursor, clicked: keysClicked } = useGridKeys({
    order, sections: keySections, selected, setSelected, lastClicked,
    onOpen: open,
    onStar: showStars && canStar ? star : undefined,
    onEscape: () => { if (infoFor) { setInfoFor(null); return true; } return false; },
  });

  const downloadForm = (compact: boolean) => downloadsEnabled && formats.length > 0 && (
    <form method="post" action={`/api/g/${slug}/download`} className={compact ? "download-sheet" : "row"}>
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
      <button className="primary" disabled={selected.size === 0 || overLimit}>
        {selected.size <= 1 ? "Download" : `Download ${selected.size} as ZIP`}
      </button>
      {hasVideo && isConverted && <p className="muted">Videos are always downloaded in their original format.</p>}
      {overLimit && <p className="error">Converting works for up to {convertLimit} photos at a time. Choose &quot;Original&quot; or select fewer.</p>}
    </form>
  );

  return (
    <div ref={wrapRef} className={`gallery${touch ? " touch" : ""}${selected.size > 0 ? " has-selection" : ""}`}>
      {!ready && <p className="notice">Loading… If this message stays, refresh the page.</p>}

      {folders.length > 0 && (
        <nav className="tabs folder-tabs" aria-label="Folders">
          <a href="#" className={folderId === null ? "active" : ""} onClick={(e) => { e.preventDefault(); pickFolder(null); }}>All photos ({items.length})</a>
          {folders.map((f) => (
            <a key={f.id} href={`?f=${f.id}`} className={folderId === f.id ? "active" : ""} onClick={(e) => { e.preventDefault(); pickFolder(f.id); }}>
              {f.name} ({items.filter((i) => f.itemIds.includes(i.id)).length})
            </a>
          ))}
        </nav>
      )}

      {/* Desktop / wide screens */}
      <div className="toolbar desk">
        <div className="row">
          <span className="count-pill">{selected.size} selected</span>
          {touch && <button type="button" onClick={() => (selectMode ? finishSelecting() : setSelectMode(true))}>{selectMode ? "Done" : "Select"}</button>}
          <button type="button" onClick={() => selectMany(visible.map((i) => i.id))}>Select all</button>
          {showStars && canStar && <button type="button" onClick={() => selectMany(items.filter((i) => i.starredByMe).map((i) => i.id))} disabled={myStars === 0}>Select starred ({myStars})</button>}
          <button type="button" onClick={() => setSelected(new Set())} disabled={selected.size === 0}>Clear</button>
          {showStars && canStar && selected.size > 0 && (
            <>
              <button type="button" onClick={() => applyStars([...selected], true)}>★ Star selected</button>
              <button type="button" onClick={() => applyStars([...selected], false)}>Unstar selected</button>
            </>
          )}
          {showStars && canStar && (
            <label className="row" style={{ gap: 6 }}><input type="checkbox" checked={onlyStarred} onChange={(e) => setOnlyStarred(e.target.checked)} /> Only starred</label>
          )}
          <span className="spacer" />
          {downloadForm(false)}
        </div>
        <p className="muted hint">
          {touch
            ? "Tap to open · Long-press or Select to choose photos"
            : `Click or Space to select · Shift-click or Shift + arrows for a range${showStars && canStar ? " · S to star" : ""} · Enter or double-click to open · Esc to clear`}
        </p>
        {!overLimit && convertLimit === null && selected.size > 100 && isConverted && <p className="muted">Large converted downloads are prepared in the background; you will get a link when ready.</p>}
      </div>

      {/* Phones / narrow screens: one compact bar */}
      <div className="toolbar compact">
        <span className="count-pill">{selected.size || selectMode ? `${selected.size} selected` : `${visible.length} photos`}</span>
        <span className="spacer" />
        {touch && (
          <button type="button" className={selectMode ? "primary" : ""} onClick={() => (selectMode ? finishSelecting() : setSelectMode(true))}>
            {selectMode ? "Done" : "Select"}
          </button>
        )}
        <div className="more-menu">
          <button type="button" aria-label="More options" aria-expanded={menuOpen} onClick={() => setMenuOpen((o) => !o)}>⋯</button>
          {menuOpen && (
            <div className="menu" role="menu" onClick={() => setMenuOpen(false)}>
              <button type="button" role="menuitem" onClick={() => { if (touch) setSelectMode(true); selectMany(visible.map((i) => i.id)); }}>Select all</button>
              {showStars && canStar && <button type="button" role="menuitem" disabled={myStars === 0} onClick={() => { if (touch) setSelectMode(true); selectMany(items.filter((i) => i.starredByMe).map((i) => i.id)); }}>Select starred ({myStars})</button>}
              {showStars && canStar && <button type="button" role="menuitemcheckbox" aria-checked={onlyStarred} onClick={() => setOnlyStarred((v) => !v)}>{onlyStarred ? "✓ " : ""}Only starred</button>}
              <button type="button" role="menuitem" disabled={selected.size === 0} onClick={() => setSelected(new Set())}>Clear selection</button>
            </div>
          )}
        </div>
      </div>
      {touch && !selectMode && <p className="muted hint compact-hint">Tap to open · Long-press to select</p>}

      {/* Bottom action bar while photos are selected (phones, and touch tablets) */}
      {selected.size > 0 && (
        <div className={`bottom-bar${touch ? " show-touch" : ""}`}>
          {sheetOpen && downloadForm(true)}
          <div className="row">
            {showStars && canStar && <button type="button" onClick={() => applyStars([...selected], true)}>★ Star</button>}
            {showStars && canStar && <button type="button" onClick={() => applyStars([...selected], false)}>Unstar</button>}
            <span className="spacer" />
            {downloadsEnabled && formats.length > 0 && (
              <button type="button" className="primary" onClick={() => setSheetOpen((o) => !o)}>{sheetOpen ? "Close" : `Download (${selected.size})`}</button>
            )}
          </div>
        </div>
      )}

      {layout.map((sec) => (
        <section key={sec.section || "_root"}>
          {sec.section && (
            <div className="row">
              <h2>{sec.section}</h2>
              <button type="button" onClick={() => selectMany(sec.items.map((i) => i.id))}>Select section</button>
            </div>
          )}
          <div className="masonry" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))` }}>
            {sec.columns.map((column, ci) => (
              <div className="mcol" key={ci}>
              {column.map((item) => {
              const r = ratioOf(item);
              const isSel = selected.has(item.id);
              return (
                <div
                  key={item.id}
                  data-photo-id={item.id}
                  className={`jtile${isSel ? " selected" : ""}${item.starredByMe ? " starred" : ""}${cursor === item.id ? " cursor" : ""}`}
                  onClick={(e) => onTap(e, item.id)}
                  onDoubleClick={() => { if (!touch) open(item.id); }}
                  onPointerDown={(e) => onPointerDown(e, item.id)}
                  onPointerMove={onPointerMove}
                  onPointerUp={endPress}
                  onPointerCancel={endPress}
                  onContextMenu={(e) => { if (touch) e.preventDefault(); }}
                  role="button"
                  aria-pressed={isSel}
                  aria-label={`${item.fileName}${isSel ? " (selected)" : ""}`}
                  tabIndex={-1}
                >
                  <div className="jbox" style={{ aspectRatio: String(r) }}>
                    {broken.has(item.id)
                      ? <div className="placeholder">{item.kind === "VIDEO" ? "Video" : "No preview"}<br />{item.fileName}</div>
                      : (
                        <img
                          src={`/api/media/${item.id}/thumb`} alt={item.fileName} loading="lazy" decoding="async" draggable={false}
                          ref={(im) => {
                            if (!im || !im.complete) return;
                            if (im.naturalWidth === 0) { if (!broken.has(item.id)) setBroken((b) => new Set(b).add(item.id)); return; }
                            const nr = im.naturalWidth / im.naturalHeight;
                            if (Math.abs(nr - r) > 0.01) setRatios((m) => (m[item.id] === nr ? m : { ...m, [item.id]: nr }));
                          }}
                          onLoad={(e) => {
                            const im = e.currentTarget;
                            if (im.naturalWidth && im.naturalHeight) {
                              const nr = im.naturalWidth / im.naturalHeight;
                              if (Math.abs(nr - r) > 0.01) setRatios((m) => ({ ...m, [item.id]: nr }));
                            }
                          }}
                          onError={() => setBroken((b) => new Set(b).add(item.id))}
                        />
                      )}
                  </div>

                  {isSel && <span className="check" aria-hidden>✓</span>}
                  {item.kind === "VIDEO" && <span className="badge">▶ Video</span>}
                  {item.kind !== "VIDEO" && item.hasRaw && <span className="badge">RAW</span>}

                  {showStars && (canStar || item.starCount > 0) && (
                    <div className={`star-slot${item.starredByMe ? " on" : ""}`} onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                      <button type="button" className={`icon-btn star-btn${item.starredByMe ? " on" : ""}`} disabled={!canStar}
                        onClick={() => star(item.id)} title={selected.has(item.id) && selected.size > 1 ? (item.starredByMe ? "Unstar all selected" : "Star all selected") : item.starredByMe ? "Unstar" : "Star"} aria-pressed={item.starredByMe}>
                        <StarIcon on={item.starredByMe} />
                      </button>
                    </div>
                  )}
                  <div className="actions" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                    <button type="button" className="icon-btn info-btn" title="File information" onClick={() => setInfoFor(infoFor === item.id ? null : item.id)}>ⓘ</button>
                    <button type="button" className="icon-btn" title="Open" onClick={() => open(item.id)}>⤢</button>
                  </div>

                  {(item.starCount > 1 || (item.starCount === 1 && !item.starredByMe) || (showComments && item.commentCount > 0)) && (
                    <div className="meta-chips">
                      {showStars && item.starCount > 0 && !(item.starCount === 1 && item.starredByMe) && <span>★ {item.starCount}</span>}
                      {showComments && item.commentCount > 0 && <span>💬 {item.commentCount}</span>}
                    </div>
                  )}

                  {infoFor === item.id && (
                    <div className="info-pop" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
                      <FileInfo item={item} />
                    </div>
                  )}
                </div>
              );
              })}
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
