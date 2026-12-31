"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { addToFolderAction, createFolderAction, removeFromFolderAction } from "@/app/admin/folder-actions";
import { useBusy } from "@/lib/busy";

/** Admin only: which folders this photo is in, with quick add/remove. */
export function FolderTags({ itemId, galleryId, folders }: { itemId: string; galleryId: string; folders: { id: string; name: string; has: boolean }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  useBusy(pending);
  const act = (fn: () => Promise<{ error?: string }>) => start(async () => { const r = await fn(); if (r.error) alert(r.error); else router.refresh(); });
  const inFolders = folders.filter((f) => f.has), others = folders.filter((f) => !f.has);
  return (
    <div className="folder-tags">
      <span className="muted">Folders:</span>
      {inFolders.length === 0 && <span className="muted">none</span>}
      {inFolders.map((f) => (
        <span key={f.id} className="tag">
          📁 {f.name}
          <button type="button" aria-label={`Remove from ${f.name}`} disabled={pending} onClick={() => act(() => removeFromFolderAction(f.id, [itemId]))}>✕</button>
        </span>
      ))}
      <select value="" disabled={pending} aria-label="Add to folder" onChange={(e) => {
        const v = e.target.value;
        if (v === "__new") { const n = prompt("New folder name"); if (n?.trim()) act(() => createFolderAction(galleryId, n, [itemId])); }
        else if (v) act(() => addToFolderAction(v, [itemId]));
      }}>
        <option value="">+ Add</option>
        {others.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        <option value="__new">New folder…</option>
      </select>
    </div>
  );
}
