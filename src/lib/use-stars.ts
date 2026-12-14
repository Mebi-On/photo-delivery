"use client";

import { useCallback, useRef } from "react";
import { setStars } from "@/app/g/[slug]/actions";

/**
 * Star state as a plain on/off value per photo.
 * Clicks update the screen instantly and are saved in one batch shortly after.
 * Each photo remembers only its latest wanted value, so rapid clicking can't
 * build a backlog, and an answer for an older click never overrides a newer one.
 */
export function useStarSync(slug: string, onSaved: (counts: Record<string, number>) => void, onFailed: (ids: string[], wanted: boolean) => void) {
  const wanted = useRef(new Map<string, boolean>()); // not yet sent
  const version = useRef(new Map<string, number>()); // bumps on every click
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    timer.current = null;
    const batch = new Map(wanted.current);
    wanted.current.clear();
    for (const on of [true, false]) {
      const ids = [...batch].filter(([, v]) => v === on).map(([id]) => id);
      if (!ids.length) continue;
      const sentAt = new Map(ids.map((id) => [id, version.current.get(id) ?? 0]));
      setStars(slug, ids, on)
        .then((counts) => {
          // Only trust the answer for photos that haven't been clicked again since.
          const fresh = Object.fromEntries(Object.entries(counts).filter(([id]) => version.current.get(id) === sentAt.get(id)));
          if (Object.keys(fresh).length) onSaved(fresh);
        })
        .catch(() => {
          const stillCurrent = ids.filter((id) => version.current.get(id) === sentAt.get(id));
          if (stillCurrent.length) onFailed(stillCurrent, on);
        });
    }
  }, [slug, onSaved, onFailed]);

  /** Record the wanted value for these photos; saved ~300 ms after the last click. */
  const request = useCallback((ids: string[], on: boolean) => {
    for (const id of ids) {
      wanted.current.set(id, on);
      version.current.set(id, (version.current.get(id) ?? 0) + 1);
    }
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(flush, 300);
  }, [flush]);

  return request;
}
