/** Pure access rules for client galleries (tested in tests/access.test.ts). */
import { createHash } from "node:crypto";

export type GalleryState = "not_found" | "expired" | "needs_password" | "ok";

export interface GalleryLike {
  type: "GALLERY" | "ALBUM";
  passwordHash: string | null;
  expiresAt: Date | null;
}

export function galleryState(
  g: GalleryLike | null | undefined,
  opts: { now: Date; passwordOk: boolean; isAdmin: boolean },
): GalleryState {
  if (!g || g.type !== "GALLERY") return "not_found";
  if (opts.isAdmin) return "ok";
  if (g.expiresAt && g.expiresAt.getTime() <= opts.now.getTime()) return "expired";
  if (g.passwordHash && !opts.passwordOk) return "needs_password";
  return "ok";
}

/** Changes whenever the password changes, so old cookies stop working. */
export function passwordVersion(passwordHash: string | null): string {
  return createHash("sha256").update(passwordHash ?? "none").digest("hex").slice(0, 16);
}

/** How a visitor is shown in admin: their name, or "Guest N" in order of first visit. */
export function visitorLabels(visitors: { id: string; name: string | null; createdAt: Date }[]): Map<string, string> {
  const out = new Map<string, string>();
  let n = 0;
  for (const v of [...visitors].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())) {
    out.set(v.id, v.name?.trim() || `Guest ${++n}`);
  }
  return out;
}

export function normaliseEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}
