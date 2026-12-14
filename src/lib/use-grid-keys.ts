"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface GridSection { columns: string[][] }

interface Options {
  /** All photo ids in gallery order (what ← / → follow). */
  order: string[];
  /** The on-screen layout: sections, each with its columns of ids (what ↑ / ↓ follow). */
  sections: GridSection[];
  selected: Set<string>;
  setSelected: (s: Set<string>) => void;
  /** Last photo clicked: where the highlight starts on the first arrow press. */
  lastClicked: string | null;
  onOpen: (id: string) => void;
  /** S key: star/unstar (left out where there's no starring, e.g. admin). */
  onStar?: (id: string) => void;
  /** Esc: return true if something else (like the info panel) was closed instead. */
  onEscape?: () => boolean;
}

/** Keys are ignored while typing in a field or using a menu. */
function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el) return false;
  return el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName);
}

/**
 * Keyboard navigation for the photo grids:
 *  ← →  previous / next in gallery order (across sections, stops at the ends)
 *  ↑ ↓  photo above / below in the same column
 *  Shift + arrows  select the range from where you started to the highlight
 *  Space select/deselect · Enter open · S star · Cmd/Ctrl+A select all · Esc clear
 */
export function useGridKeys({ order, sections, selected, setSelected, lastClicked, onOpen, onStar, onEscape }: Options) {
  const [cursor, setCursor] = useState<string | null>(null);
  // Range selection: where the Shift-run started, and what was selected before it.
  const range = useRef<{ anchor: string; base: Set<string> } | null>(null);
  const latest = useRef({ order, sections, selected, cursor, lastClicked });
  latest.current = { order, sections, selected, cursor, lastClicked };

  // If the highlighted photo disappears (filter changed), drop the highlight.
  useEffect(() => { if (cursor && !order.includes(cursor)) setCursor(null); }, [order, cursor]);

  /** Where an id sits on screen: section, column and row. */
  const locate = useCallback((id: string) => {
    const { sections } = latest.current;
    for (let s = 0; s < sections.length; s++) {
      const cols = sections[s].columns;
      for (let c = 0; c < cols.length; c++) {
        const r = cols[c].indexOf(id);
        if (r !== -1) return { s, c, r };
      }
    }
    return null;
  }, []);

  const vertical = useCallback((id: string, dir: 1 | -1): string | null => {
    const { sections } = latest.current;
    const at = locate(id);
    if (!at) return null;
    const col = sections[at.s].columns[at.c];
    if (col[at.r + dir]) return col[at.r + dir];
    // Off the top/bottom of this section: same column in the neighbouring section.
    for (let s = at.s + dir; s >= 0 && s < sections.length; s += dir) {
      const cols = sections[s].columns;
      const c = Math.min(at.c, cols.length - 1);
      const target = cols[c]?.length ? cols[c] : cols.find((x) => x.length);
      if (target?.length) return dir === 1 ? target[0] : target[target.length - 1];
    }
    return null;
  }, [locate]);

  const move = useCallback((key: string, shift: boolean) => {
    const { order, selected, cursor, lastClicked } = latest.current;
    if (!order.length) return;
    const start = cursor ?? (lastClicked && order.includes(lastClicked) ? lastClicked : order[0]);
    let next: string | null = start;
    if (cursor) {
      const i = order.indexOf(cursor);
      if (key === "ArrowRight") next = order[Math.min(order.length - 1, i + 1)];
      if (key === "ArrowLeft") next = order[Math.max(0, i - 1)];
      if (key === "ArrowDown") next = vertical(cursor, 1) ?? cursor;
      if (key === "ArrowUp") next = vertical(cursor, -1) ?? cursor;
    }
    if (!next) return;

    if (shift) {
      if (!range.current) range.current = { anchor: start, base: new Set(selected) };
      const a = order.indexOf(range.current.anchor), b = order.indexOf(next);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelected(new Set([...range.current.base, ...order.slice(lo, hi + 1)]));
    } else {
      range.current = null;
    }
    setCursor(next);
  }, [setSelected, vertical]);

  // Keep the highlighted photo on screen and focused (so screen readers follow it).
  useEffect(() => {
    if (!cursor) return;
    const el = document.querySelector<HTMLElement>(`[data-photo-id="${CSS.escape(cursor)}"]`);
    if (!el) return;
    el.focus({ preventScroll: true });
    el.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }, [cursor]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (isTyping(e.target) || e.altKey) return;
      const { order, selected, cursor } = latest.current;
      const onButton = (e.target as HTMLElement | null)?.tagName === "BUTTON";
      const k = e.key;

      if ((e.metaKey || e.ctrlKey) && (k === "a" || k === "A")) {
        e.preventDefault();
        range.current = null;
        setSelected(new Set(order));
        return;
      }
      if (e.metaKey || e.ctrlKey) return;

      if (k.startsWith("Arrow")) {
        e.preventDefault();
        move(k, e.shiftKey);
      } else if (k === "Escape") {
        if (onEscape?.()) return;
        range.current = null;
        setSelected(new Set());
      } else if (k === " " && cursor && !onButton) {
        e.preventDefault();
        range.current = null;
        const n = new Set(selected);
        if (n.has(cursor)) n.delete(cursor); else n.add(cursor);
        setSelected(n);
      } else if (k === "Enter" && cursor && !onButton) {
        e.preventDefault();
        onOpen(cursor);
      } else if ((k === "s" || k === "S") && cursor && onStar) {
        e.preventDefault();
        onStar(cursor);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [move, onOpen, onStar, onEscape, setSelected]);

  /** Call when a photo is clicked so the highlight follows the mouse once it's showing. */
  const clicked = useCallback((id: string) => {
    range.current = null;
    setCursor((c) => (c ? id : c));
  }, []);

  return { cursor, clicked };
}
