"use client";

import { useEffect, useState } from "react";

type Status = { status: string; progress: number; total: number; expiresAt: string | null; error: string | null };

export function JobProgress({ jobId, initial }: { jobId: string; initial: Status }) {
  const [s, setS] = useState(initial);
  useEffect(() => {
    if (s.status === "done" || s.status === "failed" || s.status === "expired") return;
    const t = setTimeout(async () => {
      const r = await fetch(`/api/jobs/${jobId}`, { cache: "no-store" });
      if (r.ok) setS(await r.json());
    }, 2000);
    return () => clearTimeout(t);
  }, [s, jobId]);

  if (s.status === "done") {
    return (
      <div>
        <p>Your download is ready.</p>
        <p><a href={`/api/jobs/${jobId}/file`}>Download ZIP</a></p>
        {s.expiresAt && <p>This link works until {new Date(s.expiresAt).toLocaleString()}. You can bookmark this page.</p>}
      </div>
    );
  }
  if (s.status === "failed") return <p>Sorry, preparing the download failed: {s.error}. Please try again or contact the photographer.</p>;
  if (s.status === "expired") return <p>This download link has expired. Please download again from the gallery.</p>;
  const pct = s.total ? Math.round((s.progress / s.total) * 100) : 0;
  return (
    <div>
      <p>Preparing your download… {pct}% ({s.progress} of {s.total})</p>
      <progress value={s.progress} max={s.total || 1} />
      <p>You can leave this page open, or bookmark it and come back later.</p>
    </div>
  );
}
