"use client";

import { useState, useTransition } from "react";
import { toggleStar } from "../../actions";
import { StarIcon } from "@/components/StarIcon";

export function StarButton({ slug, itemId, starred: s0, count: c0, canStar }: { slug: string; itemId: string; starred: boolean; count: number; canStar: boolean }) {
  const [state, setState] = useState({ starred: s0, count: c0 });
  const [pending, start] = useTransition();
  if (!canStar) {
    return state.count > 0 ? <span className="star-plain"><StarIcon on size={22} /> Starred by {state.count}</span> : null;
  }
  return (
    <button type="button" disabled={pending} aria-pressed={state.starred} className="star-plain-btn"
      onClick={() => start(async () => setState(await toggleStar(slug, itemId)))}>
      <span className="star-plain"><StarIcon on={state.starred} size={22} />{state.starred ? "Starred" : "Star this photo"}</span>
    </button>
  );
}
