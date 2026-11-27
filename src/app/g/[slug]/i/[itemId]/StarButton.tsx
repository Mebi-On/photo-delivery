"use client";

import { useState, useTransition } from "react";
import { toggleStar } from "../../actions";

export function StarButton({ slug, itemId, starred: s0, count: c0, canStar }: { slug: string; itemId: string; starred: boolean; count: number; canStar: boolean }) {
  const [state, setState] = useState({ starred: s0, count: c0 });
  const [pending, start] = useTransition();
  return (
    <span>
      {canStar && (
        <button type="button" disabled={pending} aria-pressed={state.starred}
          onClick={() => start(async () => setState(await toggleStar(slug, itemId)))}>
          {state.starred ? "★ Starred" : "☆ Star"}
        </button>
      )}
      {state.count > 0 && <> starred by {state.count}</>}
    </span>
  );
}
