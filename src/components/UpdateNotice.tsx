"use client";

import { useEffect, useState } from "react";

const MINE = process.env.NEXT_PUBLIC_BUILD_ID ?? "dev";
const EVERY_MS = 60_000;

/** Shows a bar when a newer version of the site has been deployed since this page was opened. */
export function UpdateNotice() {
  const [stale, setStale] = useState(false);

  useEffect(() => {
    let stopped = false;
    const check = async () => {
      if (stopped || document.visibilityState !== "visible") return;
      try {
        const r = await fetch("/api/version", { cache: "no-store" });
        const { version } = await r.json();
        if (version && version !== MINE) setStale(true);
      } catch { /* offline: try again later */ }
    };
    const id = setInterval(check, EVERY_MS);
    const onFocus = () => void check();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => { stopped = true; clearInterval(id); document.removeEventListener("visibilitychange", onFocus); window.removeEventListener("focus", onFocus); };
  }, []);

  if (!stale) return null;
  return (
    <div className="update-bar" role="status">
      A new version of this site is available.
      <button type="button" onClick={() => window.location.reload()}>Refresh</button>
      <button type="button" className="dismiss" onClick={() => setStale(false)} aria-label="Dismiss">✕</button>
    </div>
  );
}
