/**
 * Google Drive access. Two modes:
 * - API key (default): reads folders shared as "Anyone with the link can view".
 * - Service account (optional): reads private folders shared with its email.
 * If both are configured, the service account is used.
 */
import { drive as makeDrive, auth as gauth, type drive_v3 } from "@googleapis/drive";
import { readFileSync } from "node:fs";
import type { Readable } from "node:stream";
import { env } from "./env";
import type { DriveFile } from "./sync-plan";

const FOLDER = "application/vnd.google-apps.folder";

type Mode =
  | { kind: "service"; drive: drive_v3.Drive; auth: InstanceType<typeof gauth.GoogleAuth>; email: string | null }
  | { kind: "key"; drive: drive_v3.Drive; key: string };

let cached: Mode | null = null;

function client(): Mode {
  if (cached) return cached;
  const sa = env.GOOGLE_SERVICE_ACCOUNT?.trim();
  if (sa) {
    const credentials = JSON.parse(sa.startsWith("{") ? sa : readFileSync(sa, "utf8"));
    const auth = new gauth.GoogleAuth({ credentials, scopes: ["https://www.googleapis.com/auth/drive.readonly"] });
    cached = { kind: "service", auth, drive: makeDrive({ version: "v3", auth }), email: credentials.client_email ?? null };
  } else if (env.GOOGLE_API_KEY) {
    cached = { kind: "key", key: env.GOOGLE_API_KEY, drive: makeDrive({ version: "v3", auth: env.GOOGLE_API_KEY }) };
  } else {
    throw new Error("Set GOOGLE_API_KEY in .env (see SETUP.md)");
  }
  return cached;
}

/** What the admin pages tell the photographer to do with a folder. */
export function sharingInstructions(): string {
  try {
    const c = client();
    return c.kind === "key"
      ? 'In Google Drive, set the folder to "Anyone with the link can view", then paste its link.'
      : `Share the folder (Viewer) with ${c.email ?? "the service account"}, then paste its link.`;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

export function folderAccessError(): string {
  return client().kind === "key"
    ? `Can't open that folder. Make sure its sharing is set to "Anyone with the link can view".`
    : "Can't open that folder. Is it shared with the service account?";
}

/** Accepts a Drive folder URL in any of its usual shapes, or a bare id. */
export function parseFolderId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/\/folders\/([a-zA-Z0-9_-]{10,})/) ?? s.match(/[?&]id=([a-zA-Z0-9_-]{10,})/);
  if (m) return m[1];
  return /^[a-zA-Z0-9_-]{10,}$/.test(s) ? s : null;
}

async function listChildren(folderId: string): Promise<drive_v3.Schema$File[]> {
  const { drive } = client();
  const files: drive_v3.Schema$File[] = [];
  let pageToken: string | undefined;
  do {
    const res = await drive.files.list({
      q: `'${folderId}' in parents and trashed = false`,
      fields: "nextPageToken, files(id, name, mimeType, size, modifiedTime, shortcutDetails(targetId, targetMimeType))",
      pageSize: 1000,
      pageToken,
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    files.push(...(res.data.files ?? []));
    pageToken = res.data.nextPageToken ?? undefined;
  } while (pageToken);
  return files;
}

export async function getFolder(folderId: string): Promise<{ id: string; name: string }> {
  const { drive } = client();
  const res = await drive.files.get({ fileId: folderId, fields: "id, name, mimeType", supportsAllDrives: true });
  if (res.data.mimeType !== FOLDER) throw new Error("That link is not a folder");
  return { id: res.data.id!, name: res.data.name! };
}

const SHORTCUT = "application/vnd.google-apps.shortcut";

/** A Drive item that couldn't be used at all, and why (shown in the sync report). */
export interface SkippedFile { name: string; section: string; reason: string }

/**
 * All files below a folder; subfolder paths become sections. Shortcuts
 * ("Add shortcut to Drive") are followed to the real file or folder.
 */
export async function listFolderRecursive(rootId: string, skipped: SkippedFile[] = []): Promise<DriveFile[]> {
  const out: DriveFile[] = [];
  const queue: { id: string; path: string }[] = [{ id: rootId, path: "" }];
  const visited = new Set<string>([rootId]);
  const { drive } = client();
  while (queue.length) {
    const { id, path } = queue.shift()!;
    for (const child of await listChildren(id)) {
      let f = child;
      if (f.mimeType === SHORTCUT) {
        const target = f.shortcutDetails?.targetId;
        try {
          const t = (await drive.files.get({ fileId: target!, fields: "id, name, mimeType, size, modifiedTime", supportsAllDrives: true })).data;
          f = { ...t, name: f.name ?? t.name }; // keep the shortcut's name, as shown in the folder
        } catch {
          skipped.push({ name: f.name!, section: path, reason: "Shortcut to a file this site can't open (share the original with \"Anyone with the link\")" });
          continue;
        }
      }
      if (f.mimeType === FOLDER) {
        if (visited.has(f.id!)) continue; // shortcut loops
        visited.add(f.id!);
        queue.push({ id: f.id!, path: path ? `${path}/${f.name}` : f.name! });
      } else if (f.size) {
        out.push({ id: f.id!, name: f.name!, mimeType: f.mimeType ?? "", size: Number(f.size), modifiedTime: f.modifiedTime ?? "", section: path });
      } else {
        skipped.push({ name: f.name!, section: path, reason: "Google Docs/Sheets file, not a photo" });
      }
    }
  }
  return out;
}

/** Direct subfolders (portfolio albums). */
export async function listSubfolders(folderId: string): Promise<{ id: string; name: string }[]> {
  return (await listChildren(folderId)).filter((f) => f.mimeType === FOLDER).map((f) => ({ id: f.id!, name: f.name! }));
}

export interface DriveStream { status: number; headers: Record<string, string>; body: Readable }

/** Stream a file's bytes, passing through an HTTP Range header (for video seeking). */
export async function streamFile(fileId: string, range?: string | null): Promise<DriveStream> {
  const { drive } = client();
  let res;
  try {
    res = await drive.files.get(
      { fileId, alt: "media", supportsAllDrives: true },
      { responseType: "stream", headers: range ? { Range: range } : {}, validateStatus: (s) => s < 400 },
    );
  } catch (e) {
    throw new DriveError(await describeDriveError(e), e);
  }
  // Newer Google client libraries return a fetch-style Headers object, older ones a plain object.
  const raw = res.headers as unknown as { get?: (k: string) => string | null } & Record<string, unknown>;
  const headers: Record<string, string> = {};
  for (const h of ["content-length", "content-range", "content-type", "accept-ranges"]) {
    const v = typeof raw.get === "function" ? raw.get(h) : raw[h];
    if (v) headers[h] = String(v);
  }
  return { status: res.status, headers, body: res.data as unknown as Readable };
}

/** A Drive request that failed, with a message a person can act on. */
export class DriveError extends Error {
  constructor(message: string, readonly cause?: unknown) { super(message); this.name = "DriveError"; }
}

/** Turns Google's error (often hidden inside a streamed body) into plain words. */
async function describeDriveError(e: unknown): Promise<string> {
  const err = e as { status?: number; response?: { status?: number; data?: unknown }; message?: string };
  const status = err.response?.status ?? err.status;
  let reason = "", detail = "";
  try {
    let data = err.response?.data;
    if (data && typeof (data as Readable).on === "function") {
      const chunks: Buffer[] = [];
      for await (const c of data as Readable) { chunks.push(Buffer.from(c as Buffer)); if (chunks.length > 20) break; }
      data = Buffer.concat(chunks).toString("utf8");
    }
    const parsed = typeof data === "string" ? JSON.parse(data) : data;
    const g = (parsed as { error?: { message?: string; errors?: { reason?: string }[] } })?.error;
    reason = g?.errors?.[0]?.reason ?? "";
    detail = g?.message ?? "";
  } catch { /* body wasn't JSON */ }
  if (reason === "downloadQuotaExceeded" || reason === "rateLimitExceeded" || reason === "userRateLimitExceeded")
    return "Google Drive is limiting downloads of this file right now (too many downloads in a short time). Try again later.";
  if (reason === "cannotDownloadFile")
    return "The owner of this file has turned off downloading in Google Drive.";
  if (status === 404)
    return "Google Drive can't find this file. It may have been moved, deleted, or isn't shared with \"Anyone with the link\".";
  if (status === 403)
    return `Google Drive refused to send this file${detail ? `: ${detail}` : ""}. Check it's shared with "Anyone with the link".`;
  return `Google Drive error${status ? ` ${status}` : ""}: ${detail || err.message || String(e)}`;
}

export async function downloadFile(fileId: string): Promise<Buffer> {
  const { body } = await streamFile(fileId);
  const chunks: Buffer[] = [];
  for await (const c of body) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

/** For tools (ffmpeg) that fetch Drive URLs themselves. */
export async function mediaRequest(fileId: string): Promise<{ url: string; headers: Record<string, string> }> {
  const c = client();
  const base = `https://www.googleapis.com/drive/v3/files/${fileId}?alt=media&supportsAllDrives=true`;
  if (c.kind === "key") return { url: `${base}&key=${encodeURIComponent(c.key)}`, headers: {} };
  const token = await c.auth.getAccessToken();
  if (!token) throw new Error("Could not get Drive access token");
  return { url: base, headers: { Authorization: `Bearer ${token}` } };
}

/**
 * Google's own thumbnail for a file, resized to `size` px on the long side.
 * Much faster than downloading the original (works for JPEG, HEIC, most RAW and video).
 * Returns null when Drive has no thumbnail for the file.
 */
export async function driveThumbnail(fileId: string, size: number): Promise<Buffer | null> {
  const c = client();
  const res = await c.drive.files.get({ fileId, fields: "thumbnailLink, hasThumbnail", supportsAllDrives: true });
  const link = res.data.thumbnailLink;
  if (!link) return null;
  const url = /=s\d+$/.test(link) ? link.replace(/=s\d+$/, `=s${size}`) : `${link}=s${size}`;
  const headers: Record<string, string> = {};
  if (c.kind === "service") {
    const token = await c.auth.getAccessToken();
    if (token) headers.Authorization = `Bearer ${token}`;
  }
  const r = await fetch(url, { headers });
  if (!r.ok) return null;
  const buf = Buffer.from(await r.arrayBuffer());
  return buf.length > 500 ? buf : null;
}

/** Read part of a file (HTTP Range), e.g. to pull a RAW file's embedded preview without the whole file. */
export async function readFileRange(fileId: string, start: number, length: number): Promise<Buffer> {
  const s = await streamFile(fileId, `bytes=${start}-${start + length - 1}`);
  const chunks: Buffer[] = [];
  let got = 0;
  for await (const c of s.body) {
    chunks.push(c as Buffer);
    got += (c as Buffer).length;
    if (s.status === 200 && got >= start + length) { s.body.destroy(); break; } // server ignored Range: stop early
  }
  const buf = Buffer.concat(chunks);
  return s.status === 206 ? buf.subarray(0, length) : buf.subarray(start, start + length);
}
