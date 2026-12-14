"use client";

import { useCallback, useState } from "react";
import { StarIcon } from "@/components/StarIcon";
import { useStarSync } from "@/lib/use-stars";

export function StarButton({ slug, itemId, starred: s0, count: c0, canStar }: { slug: string; itemId: string; starred: boolean; count: number; canStar: boolean }) {
  const [starred, setStarred] = useState(s0);
  const [count, setCount] = useState(c0);
  const onSaved = useCallback((counts: Record<string, number>) => { if (itemId in counts) setCount(counts[itemId]); }, [itemId]);
  const onFailed = useCallback((_ids: string[], wanted: boolean) => {
    setStarred(!wanted);
    setCount((c) => Math.max(0, c + (wanted ? -1 : 1)));
    alert("Could not save your star. Please try again.");
  }, []);
  const requestStars = useStarSync(slug, onSaved, onFailed);

  if (!canStar) {
    return count > 0 ? <span className="star-plain"><StarIcon on size={22} /> Starred by {count}</span> : null;
  }
  const toggle = () => {
    const on = !starred;
    setStarred(on);
    setCount((c) => Math.max(0, c + (on ? 1 : -1)));
    requestStars([itemId], on);
  };
  return (
    <button type="button" aria-pressed={starred} className="star-plain-btn" onClick={toggle}>
      <span className="star-plain"><StarIcon on={starred} size={22} />{starred ? "Starred" : "Star this photo"}</span>
    </button>
  );
}
