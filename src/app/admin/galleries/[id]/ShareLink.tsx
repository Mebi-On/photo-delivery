"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { disableShareLinkAction, enableShareLinkAction, regenerateShareLinkAction, setSharePasswordAction } from "../../folder-actions";
import { useBusy } from "@/lib/busy";

export interface ShareFolder { id: string; name: string; shareToken: string | null; sharePassword: boolean; count: number }

/** Share-link window for one folder: copy, WhatsApp, password, make new, turn off. */
export function ShareLinkDialog({ folder, onClose }: { folder: ShareFolder; onClose: () => void }) {
  const router = useRouter();
  const ref = useRef<HTMLDialogElement>(null);
  const [token, setToken] = useState(folder.shareToken);
  const [hasPw, setHasPw] = useState(folder.sharePassword);
  const [pw, setPw] = useState("");
  const [msg, setMsg] = useState("");
  const [pending, start] = useTransition();
  useBusy(pending);
  useEffect(() => { ref.current?.showModal(); }, []);

  const url = token ? `${window.location.origin}/f/${token}` : "";
  const act = (fn: () => Promise<{ error?: string; token?: string | null }>, done?: (r: { token?: string | null }) => void) => start(async () => {
    const r = await fn();
    if (r.error) setMsg(r.error); else { done?.(r); router.refresh(); }
  });
  const copy = async () => {
    try { await navigator.clipboard.writeText(url); setMsg("Link copied"); } catch { setMsg("Select the link and copy it"); }
  };
  const text = `Your photos (${folder.name}): ${url}${hasPw ? "\n(Ask me for the password)" : ""}`;

  return (
    <dialog ref={ref} className="share-dialog" onClose={onClose} onClick={(e) => { if (e.target === ref.current) ref.current?.close(); }}>
      <h2>Share “{folder.name}”</h2>
      <p className="muted">Anyone with this link sees only the {folder.count} {folder.count === 1 ? "photo" : "photos"} in this folder, not the rest of the gallery.</p>
      {!token ? (
        <button className="primary" disabled={pending} onClick={() => act(() => enableShareLinkAction(folder.id), (r) => setToken(r.token ?? null))}>Create link</button>
      ) : (
        <>
          <div className="row share-url">
            <input readOnly value={url} aria-label="Share link" onFocus={(e) => e.currentTarget.select()} />
            <button className="primary" onClick={copy}>Copy</button>
            <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(text)}`} target="_blank" rel="noopener noreferrer">WhatsApp</a>
          </div>
          <form className="row" onSubmit={(e) => { e.preventDefault(); act(() => setSharePasswordAction(folder.id, pw), () => { setHasPw(!!pw.trim()); setPw(""); setMsg(pw.trim() ? "Password set" : "Password removed"); }); }}>
            <input type="password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder={hasPw ? "New password" : "Password (optional)"} aria-label="Link password" autoComplete="new-password" />
            <button disabled={pending || !pw.trim()}>{hasPw ? "Change password" : "Set password"}</button>
            {hasPw && <button type="button" disabled={pending} onClick={() => act(() => setSharePasswordAction(folder.id, ""), () => { setHasPw(false); setMsg("Password removed"); })}>Remove password</button>}
          </form>
          <div className="row">
            <button disabled={pending} onClick={() => { if (confirm("Make a new link? The current link stops working.")) act(() => regenerateShareLinkAction(folder.id), (r) => { setToken(r.token ?? null); setMsg("New link made; the old one no longer works"); }); }}>Make new link</button>
            <button className="danger" disabled={pending} onClick={() => { if (confirm("Turn off this link? People using it lose access.")) act(() => disableShareLinkAction(folder.id), () => { setToken(null); setMsg("Link turned off"); }); }}>Turn off link</button>
          </div>
        </>
      )}
      <p className="muted" role="status" aria-live="polite">{msg}</p>
      <div className="row"><span className="spacer" /><button onClick={() => ref.current?.close()}>Done</button></div>
    </dialog>
  );
}
