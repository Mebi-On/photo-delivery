"use client";

import { useEffect, useRef, useState } from "react";
import { NoPreview } from "./NoPreview";

/** Thumbnail that is generated on first request; shows a placeholder if there is none. */
export function Thumb({ id, alt, label }: { id: string; alt: string; label?: string }) {
  const [failed, setFailed] = useState(false);
  const ref = useRef<HTMLImageElement>(null);
  // An image can fail before React attaches onError; catch that case after mount.
  useEffect(() => {
    const img = ref.current;
    if (img && img.complete && img.naturalWidth === 0) setFailed(true);
  }, []);
  if (failed) return <NoPreview fileName={alt} note={label === "Video" ? undefined : "No preview"} kind={label === "Video" ? "VIDEO" : undefined} />;
  return <img ref={ref} src={`/api/media/${id}/thumb`} alt={alt} loading="lazy" decoding="async" onError={() => setFailed(true)} />;
}
