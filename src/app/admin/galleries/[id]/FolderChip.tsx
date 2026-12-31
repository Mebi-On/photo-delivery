"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import { ShareLinkDialog } from "./ShareLink";
import { deleteFolderAction, renameFolderAction, setFolderVisibilityAction } from "../../folder-actions";
import { useBusy } from "@/lib/busy";

/** A folder in the Photos filter row, with a ⋯ menu: rename, show to client, download, delete. */
type ChipFolder = { id: string; name: string; visibleToClient: boolean; itemIds: string[]; kind: string; shareToken: string | null; sharePassword: boolean };

export function FolderChip({ folder, slug, active }: { folder: ChipFolder; slug: string; active: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [pending, start] = useTransition();
  useBusy(pending);
  const dl = useRef<HTMLFormElement>(null);
  const [format, setFormat] = useState<string>("original");

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => { if (!(e.target as HTMLElement).closest(`[data-folder-menu="${folder.id}"]`)) setOpen(false); };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open, folder.id]);

  const act = (fn: () => Promise<{ error?: string }>, after?: () => void) => start(async () => {
    const r = await fn();
    if (r.error) alert(r.error); else { after?.(); router.refresh(); }
  });

  return (
    <span className="folder-chip more-menu" data-folder-menu={folder.id}>
      <Link href={`?tab=photos&filter=folder:${folder.id}`} className={`btn${active ? " primary" : ""}`}>
        {folder.kind === "person" ? "👤" : "📁"} {folder.name} ({folder.itemIds.length}){folder.visibleToClient ? " · shown" : ""}{folder.shareToken ? " · 🔗" : ""}
      </Link>
      <button type="button" className="chip-more" aria-label={`${folder.name} options`} aria-expanded={open} disabled={pending} onClick={() => setOpen((o) => !o)}>⋯</button>
      {open && (
        <div className="menu" role="menu">
          <button type="button" role="menuitem" onClick={() => { const n = prompt("Rename folder", folder.name); if (n && n.trim() !== folder.name) act(() => renameFolderAction(folder.id, n)); setOpen(false); }}>Rename…</button>
          <button type="button" role="menuitemcheckbox" aria-checked={folder.visibleToClient} onClick={() => { act(() => setFolderVisibilityAction(folder.id, !folder.visibleToClient)); setOpen(false); }}>
            {folder.visibleToClient ? "✓ Shown to client" : "Show to client"}
          </button>
          <button type="button" role="menuitem" onClick={() => { setSharing(true); setOpen(false); }}>{folder.shareToken ? "Share link (on)…" : "Share link…"}</button>
          <div className="menu-download">
            <select value={format} onChange={(e) => setFormat(e.target.value)} aria-label="Download format">
              {FORMATS.map((f) => <option key={f} value={f}>{FORMAT_LABELS[f]}</option>)}
            </select>
            <button type="button" disabled={!folder.itemIds.length} onClick={() => { dl.current?.requestSubmit(); setOpen(false); }}>Download folder (ZIP)</button>
          </div>
          <button type="button" role="menuitem" className="danger" onClick={() => {
            if (confirm(`Delete the folder "${folder.name}"? The photos stay in the gallery.`)) act(() => deleteFolderAction(folder.id), () => { if (active) router.push("?tab=photos"); });
            setOpen(false);
          }}>Delete folder</button>
        </div>
      )}
      {sharing && <ShareLinkDialog folder={{ ...folder, count: folder.itemIds.length }} onClose={() => setSharing(false)} />}
      <form ref={dl} method="post" action={`/api/g/${slug}/download`} hidden data-download>
        {folder.itemIds.map((id) => <input key={id} type="hidden" name="itemIds" value={id} />)}
        <input type="hidden" name="format" value={format} />
        <input type="hidden" name="size" value="full" />
      </form>
    </span>
  );
}
