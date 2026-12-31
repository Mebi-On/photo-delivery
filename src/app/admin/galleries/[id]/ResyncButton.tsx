"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resyncNow } from "../../actions";
import { useBusy } from "@/lib/busy";

/** Resync with a visible "Syncing…" state and the result (or the error) afterwards. */
export function ResyncButton({ galleryId }: { galleryId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useBusy(pending);
  const [result, setResult] = useState<{ ok: boolean; message: string } | null>(null);
  return (
    <span className="resync">
      <button disabled={pending} onClick={() => start(async () => {
        setResult(null);
        try {
          setResult(await resyncNow(galleryId));
          router.refresh();
        } catch (e) {
          // Usually the page is older than the server (after an update): a reload fixes it.
          setResult({ ok: false, message: `Couldn't reach the server (${e instanceof Error ? e.message : String(e)}). Reload the page and try again.` });
        }
      })}>
        {pending ? "Syncing…" : "Resync from Drive"}
      </button>
      {result && <span role="status" className={result.ok ? "muted resync-msg" : "error resync-msg"}>{result.message}</span>}
    </span>
  );
}
