"use client";

import { useState, useTransition } from "react";
import { toggleStar } from "../../actions";

export function StarButton({ slug, itemId, starred: s0, count: c0, canStar }: { slug: string; itemId: string; starred: boolean; count: number; canStar: boolean }) {
  const [state, setState] = useState({ starred: s0, count: c0 });
  const [pending, start] = useTransition();
  if (!canStar) {
    return state.count > 0 ? <span className="star readonly"><span className="icon" style={{ color: "var(--star)" }}>★</span>Starred by {state.count}</span> : null;
  }
  return (
    <button type="button" disabled={pending} aria-pressed={state.starred} className={`star${state.starred ? " on" : ""}`}
      onClick={() => start(async () => setState(await toggleStar(slug, itemId)))}>
      <span className="icon">{state.starred ? "★" : "☆"}</span>
      {state.starred ? "Starred" : "Star this photo"}{state.count > 0 && ` · ${state.count}`}
    </button>
  );
}
