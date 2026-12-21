"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { PersonView } from "@/lib/people";
import { faceCropStyle, loadFaceModel, scanPhoto, type ScannedFace } from "@/lib/face-scan";
import {
  createPeopleFoldersAction, forgetFacesAction, mergePeopleAction, pendingScanAction, regroupAction,
  removeFaceAction, renamePersonAction, rescanForOutfitsAction, saveScansAction, setSkippedAction,
} from "../../people-actions";
import { ShareLinkDialog, type ShareFolder } from "./ShareLink";

const STRICT = 0.42, LOOSE = 0.58, DEFAULT = 0.5;
const preview = (id: string) => `/api/media/${id}/preview`;

interface Stats { total: number; scanned: number; pending: number; faces: number; oldScans: number }
interface FolderInfo { id: string; name: string; kind: string; shareToken: string | null; sharePassword: boolean; itemIds: string[] }

export function PeoplePanel({ galleryId, people, stats, folders, autoScan }: {
  galleryId: string; people: PersonView[]; stats: Stats; folders: FolderInfo[]; autoScan: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [progress, setProgress] = useState<{ done: number; total: number; phase: string } | null>(null);
  const [error, setError] = useState("");
  const [threshold, setThreshold] = useState(DEFAULT);
  const [everyone, setEveryone] = useState(false);
  const [sharing, setSharing] = useState<ShareFolder | null>(null);
  const scanning = progress !== null;
  const started = useRef(false);

  useEffect(() => {
    if (!scanning) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [scanning]);

  const scan = async () => {
    setError("");
    setProgress({ done: 0, total: 0, phase: "Loading the face model…" });
    try {
      const ids = await pendingScanAction(galleryId);
      const api = await loadFaceModel();
      let batch: { itemId: string; faces: ScannedFace[] }[] = [];
      for (let i = 0; i < ids.length; i++) {
        setProgress({ done: i, total: ids.length, phase: "Looking for faces" });
        let faces: ScannedFace[] = [];
        try { faces = await scanPhoto(api, preview(ids[i])); } catch { /* no preview: counts as no faces */ }
        batch.push({ itemId: ids[i], faces });
        if (batch.length >= 5) { await saveScansAction(galleryId, batch); batch = []; }
      }
      if (batch.length) await saveScansAction(galleryId, batch);
      setProgress({ done: ids.length, total: ids.length, phase: "Grouping people…" });
      await regroupAction(galleryId, threshold);
      router.refresh();
    } catch (e) {
      setError(`Scanning stopped: ${(e as Error).message}. Photos scanned so far are saved; press the button again to carry on.`);
    } finally {
      setProgress(null);
    }
  };

  // "Scan now" from the gallery notice opens this tab with ?scan=1.
  useEffect(() => {
    if (autoScan && stats.pending > 0 && !started.current) { started.current = true; void scan(); }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoScan]);

  const act = (fn: () => Promise<{ error?: string }>) => start(async () => {
    const r = await fn();
    if (r.error) setError(r.error); else { setError(""); router.refresh(); }
  });

  const shown = useMemo(() => people.filter((p) => everyone || p.photoCount >= 2 || p.folderId), [people, everyone]);
  const hiddenCount = people.length - shown.length;
  const waiting = people.filter((p) => !p.folderId && !p.skipped && (everyone || p.photoCount >= 2)).length;
  const oneOffs = folders.find((f) => f.kind === "oneoffs");
  const folderById = new Map(folders.map((f) => [f.id, f]));
  const hasData = stats.scanned > 0 || people.length > 0;

  return (
    <section className="people">
      {sharing && <ShareLinkDialog folder={sharing} onClose={() => { setSharing(null); router.refresh(); }} />}

      {scanning ? (
        <div className="scan-progress" role="status">
          <p><strong>{progress.phase}</strong>{progress.total > 0 && <> · {progress.done} of {progress.total} photos</>}</p>
          <progress max={progress.total || 1} value={progress.done} />
          <p className="muted">Keep this tab open. Your photos are checked here in your browser; only face fingerprints are saved.</p>
        </div>
      ) : !hasData ? (
        <div className="card-box people-intro">
          <h2>Group by person</h2>
          <p>Finds the faces in this gallery&apos;s {stats.total} photos and groups them by person, so you can make a folder (and a share link) for each one.</p>
          <p className="muted">It runs in this browser and takes a few minutes for a few hundred photos. Dark shots, side profiles and sunglasses may be missed.</p>
          <button className="primary" onClick={scan} disabled={stats.total === 0}>Group by person</button>
        </div>
      ) : (
        <>
          {stats.oldScans > 0 && (
            <p className="notice">
              Outfits now help tell people apart. {stats.oldScans} {stats.oldScans === 1 ? "photo was" : "photos were"} scanned before that.{" "}
              <button disabled={pending} onClick={async () => { await rescanForOutfitsAction(galleryId); await scan(); }}>Rescan to use outfits</button>
              <span className="muted"> Your names, merges and fixes are kept.</span>
            </p>
          )}
          <div className="row people-tools">
            <button onClick={scan} disabled={stats.pending === 0 || pending} title={stats.pending === 0 ? "Resync finds new photos; they can be scanned then" : undefined}>
              Scan new photos{stats.pending ? ` (${stats.pending})` : ""}
            </button>
            <label className="slider">
              <span>Strict</span>
              <input type="range" min={STRICT} max={LOOSE} step={0.01} value={threshold} disabled={pending}
                onChange={(e) => setThreshold(Number(e.target.value))}
                onPointerUp={() => act(() => regroupAction(galleryId, threshold))}
                onKeyUp={(e) => { if (e.key.startsWith("Arrow")) act(() => regroupAction(galleryId, threshold)); }}
                aria-label="How alike faces must be to count as the same person" />
              <span>Loose</span>
            </label>
            <label><input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} /> Show everyone{hiddenCount ? ` (+${hiddenCount} in 1 photo)` : ""}</label>
            <span className="spacer" />
            <button className="primary" disabled={pending || waiting === 0} onClick={() => act(() => createPeopleFoldersAction(galleryId, everyone ? 1 : 2))}>
              Create folders{waiting ? ` (${waiting})` : ""}
            </button>
          </div>
          <p className="muted">
            {stats.scanned} of {stats.total} photos scanned · {stats.faces} faces · {people.length} {people.length === 1 ? "person" : "people"}.
            {" "}Name people, merge duplicates and skip anyone you don&apos;t need, then press Create folders. New folders are hidden from the client until you show them.
          </p>
          {pending && <p className="muted" role="status">Updating…</p>}
          {shown.length === 0 && <p className="muted">No faces found in two or more photos yet.</p>}

          <ul className="people-grid">
            {shown.map((p) => {
              const folder = p.folderId ? folderById.get(p.folderId) : undefined;
              return (
                <li key={p.id} className={`person${p.skipped ? " skipped" : ""}`}>
                  <div className="person-face" style={p.faces[0] ? faceCropStyle(preview(p.faces[0].itemId), p.faces[0]) : undefined} role="img" aria-label={p.label} />
                  <div className="person-body">
                    <input key={p.label} defaultValue={p.name ?? ""} placeholder={p.label} aria-label={`Name for ${p.label}`} maxLength={60}
                      onBlur={(e) => { const v = e.currentTarget.value.trim(); if (v !== (p.name ?? "")) act(() => renamePersonAction(p.id, v)); }}
                      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
                    <p className="muted">{p.photoCount} {p.photoCount === 1 ? "photo" : "photos"}{p.skipped ? " · skipped" : ""}</p>
                    <div className="row">
                      {folder ? (
                        <>
                          <Link className="btn" href={`?tab=photos&filter=folder:${folder.id}`}>👤 Folder</Link>
                          <button onClick={() => setSharing({ id: folder.id, name: folder.name, shareToken: folder.shareToken, sharePassword: folder.sharePassword, count: folder.itemIds.length })}>
                            {folder.shareToken ? "🔗 Link" : "Share link"}
                          </button>
                        </>
                      ) : (
                        <button onClick={() => act(() => setSkippedAction(p.id, !p.skipped))}>{p.skipped ? "Don't skip" : "Skip"}</button>
                      )}
                      <select value="" aria-label={`Merge ${p.label} into another person`} disabled={pending}
                        onChange={(e) => { const t = e.target.value; if (t) act(() => mergePeopleAction(p.id, t)); }}>
                        <option value="">Same as…</option>
                        {people.filter((o) => o.id !== p.id).map((o) => <option key={o.id} value={o.id}>{o.label} ({o.photoCount})</option>)}
                      </select>
                    </div>
                    <details>
                      <summary className="muted">Check photos{p.faces.some((f) => f.viaOutfit) ? ` · ${p.faces.filter((f) => f.viaOutfit).length} 👕` : ""}</summary>
                      <ul className="face-list">
                        {p.faces.map((f) => (
                          <li key={f.id}>
                            <span className="face-mini" style={faceCropStyle(preview(f.itemId), f)} />
                            {f.viaOutfit && <span className="face-outfit" title="Matched with help from the outfit: worth a check">👕</span>}
                            <button className="face-x" title="Not this person" aria-label="Not this person" onClick={() => act(() => removeFaceAction(f.id))}>✕</button>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </div>
                </li>
              );
            })}
          </ul>

          {oneOffs && (
            <p className="muted">📁 <Link href={`?tab=photos&filter=folder:${oneOffs.id}`}>{oneOffs.name}</Link> holds {oneOffs.itemIds.length} photos with faces that aren&apos;t in anyone&apos;s folder.</p>
          )}
          <details className="danger-zone">
            <summary className="muted">Face data</summary>
            <p className="muted">Face fingerprints are only used here, never shown to clients, and are deleted with the gallery.</p>
            <button className="danger" disabled={pending} onClick={() => { if (confirm("Forget all face data for this gallery? Your folders stay.")) act(() => forgetFacesAction(galleryId)); }}>Forget face data</button>
          </details>
        </>
      )}
      {error && <p className="error" role="alert">{error}</p>}
    </section>
  );
}
