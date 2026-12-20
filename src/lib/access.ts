import { cookies, headers } from "next/headers";
import { and, eq, isNotNull } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Collection, MediaItem, Visitor } from "@/db/schema";
import { sign, verify } from "./signed";
import { env, config } from "./env";
import { galleryState, passwordVersion, type GalleryState } from "./access-rules";
import { isAdmin } from "./auth";

const pwCookie = (id: string) => `pw_${id}`;
const visCookie = (id: string) => `vis_${id}`;
const linkCookie = (folderId: string) => `lk_${folderId}`;
/** Gallery keys starting with this are folder share links: "~<token>" (served at /f/<token>). */
export const LINK_PREFIX = "~";
export const isLinkKey = (key: string) => key.startsWith(LINK_PREFIX);
/** Where a gallery key lives in the address bar. */
export const keyBase = (key: string) => (isLinkKey(key) ? `/f/${key.slice(1)}` : `/g/${key}`);
const DAY = 24 * 3600_000;
/** Secure cookies only when the site is served over https (Safari drops them on http://localhost). */
const secureCookies = () => (process.env.APP_URL ?? "").startsWith("https://");

/** A share link only shows one folder's photos. */
export interface LinkScope { folderId: string; folderName: string; token: string; itemIds: Set<string> }

export interface GalleryContext {
  state: GalleryState;
  gallery: Collection | null;
  visitor: Visitor | null;
  admin: boolean;
  /** Set when opened through a folder share link. */
  scope: LinkScope | null;
}

const linkGrant = (folderId: string, token: string, passwordHash: string | null) => `${folderId}:${token}:${passwordVersion(passwordHash)}`;

async function readVisitor(galleryId: string): Promise<Visitor | null> {
  const visitorId = verify((await cookies()).get(visCookie(galleryId))?.value, env.SESSION_SECRET);
  if (!visitorId) return null;
  return (await db.query.visitors.findFirst({ where: and(eq(schema.visitors.id, visitorId), eq(schema.visitors.collectionId, galleryId)) })) ?? null;
}

/** Context for a share link "~<token>". Only that folder's photos are in scope. */
async function getLinkContext(token: string): Promise<GalleryContext> {
  const admin = await isAdmin();
  const none: GalleryContext = { state: "not_found", gallery: null, visitor: null, admin, scope: null };
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(token)) return none;
  const folder = await db.query.folders.findFirst({ where: eq(schema.folders.shareToken, token) });
  if (!folder) return none;
  const gallery = await db.query.collections.findFirst({ where: eq(schema.collections.id, folder.collectionId) });
  if (!gallery) return none;
  const jar = await cookies();
  const passwordOk = verify(jar.get(linkCookie(folder.id))?.value, env.SESSION_SECRET) === linkGrant(folder.id, token, folder.sharePasswordHash);
  const state = galleryState({ type: gallery.type, passwordHash: folder.sharePasswordHash, expiresAt: gallery.expiresAt }, { now: new Date(), passwordOk, isAdmin: admin });
  const itemIds = new Set((await db.select({ itemId: schema.folderItems.itemId }).from(schema.folderItems).where(eq(schema.folderItems.folderId, folder.id))).map((r) => r.itemId));
  return { state, gallery, visitor: await readVisitor(gallery.id), admin, scope: { folderId: folder.id, folderName: folder.name, token, itemIds } };
}

/** A gallery key is a gallery slug, or "~<token>" for a folder share link. */
export async function getGalleryContext(slug: string): Promise<GalleryContext> {
  if (isLinkKey(slug)) return getLinkContext(slug.slice(LINK_PREFIX.length));
  const gallery = (await db.query.collections.findFirst({ where: eq(schema.collections.slug, slug) })) ?? null;
  const admin = await isAdmin();
  if (!gallery) return { state: "not_found", gallery: null, visitor: null, admin, scope: null };

  const jar = await cookies();
  const pw = verify(jar.get(pwCookie(gallery.id))?.value, env.SESSION_SECRET);
  const passwordOk = pw === `${gallery.id}:${passwordVersion(gallery.passwordHash)}`;

  let visitor: Visitor | null = null;
  const visitorId = verify(jar.get(visCookie(gallery.id))?.value, env.SESSION_SECRET);
  if (visitorId) {
    visitor = (await db.query.visitors.findFirst({
      where: and(eq(schema.visitors.id, visitorId), eq(schema.visitors.collectionId, gallery.id)),
    })) ?? null;
  }
  const state = galleryState(gallery, { now: new Date(), passwordOk, isAdmin: admin });
  return { state, gallery, visitor, admin, scope: null };
}

/** Is this photo visible in this context? (A share link only reaches its folder.) */
export function inScope(ctx: GalleryContext, itemId: string): boolean {
  return !ctx.scope || ctx.scope.itemIds.has(itemId);
}

export async function grantLinkPassword(folderId: string, token: string, passwordHash: string | null) {
  (await cookies()).set(linkCookie(folderId), sign(linkGrant(folderId, token, passwordHash), env.SESSION_SECRET, config.passwordCookieDays * DAY), {
    httpOnly: true, sameSite: "lax", secure: secureCookies(), maxAge: config.passwordCookieDays * 86400, path: "/",
  });
}

/** This browser's visitor id for a gallery, if any (no checks on the gallery itself). */
export async function currentVisitorId(galleryId: string): Promise<string | null> {
  return verify((await cookies()).get(visCookie(galleryId))?.value, env.SESSION_SECRET) ?? null;
}

export async function grantPassword(gallery: Collection) {
  (await cookies()).set(pwCookie(gallery.id), sign(`${gallery.id}:${passwordVersion(gallery.passwordHash)}`, env.SESSION_SECRET, config.passwordCookieDays * DAY), {
    httpOnly: true, sameSite: "lax", secure: secureCookies(), maxAge: config.passwordCookieDays * 86400, path: "/",
  });
}

/** This browser's visitor for a gallery, created on first need (stars, comments). Server actions only. */
export async function ensureVisitor(galleryId: string, existing: Visitor | null, viaFolderId: string | null = null): Promise<Visitor> {
  if (existing) return existing;
  const [row] = await db.insert(schema.visitors).values({ collectionId: galleryId, viaFolderId }).returning();
  await setVisitorCookie(galleryId, row.id);
  return row;
}

export async function setVisitorCookie(galleryId: string, visitorId: string) {
  (await cookies()).set(visCookie(galleryId), sign(visitorId, env.SESSION_SECRET, 365 * DAY), {
    httpOnly: true, sameSite: "lax", secure: secureCookies(), maxAge: 365 * 86400, path: "/",
  });
}

export async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0].trim() || h.get("x-real-ip") || "unknown";
}

/** Can the current request see this item's media? Returns the item when yes. */
export async function itemAccess(itemId: string): Promise<{ item: MediaItem; collection: Collection; visitor: Visitor | null; admin: boolean } | null> {
  const item = await db.query.mediaItems.findFirst({ where: eq(schema.mediaItems.id, itemId) });
  if (!item) return null;
  const collection = await db.query.collections.findFirst({ where: eq(schema.collections.id, item.collectionId) });
  if (!collection) return null;
  if (collection.type === "ALBUM") {
    return item.removedAt ? null : { item, collection, visitor: null, admin: false };
  }
  const ctx = await getGalleryContext(collection.slug);
  if (ctx.state === "ok") {
    if (item.removedAt && !ctx.admin) return null;
    return { item, collection, visitor: ctx.visitor, admin: ctx.admin };
  }
  // Not let into the whole gallery: allowed if the photo is in a folder whose share link this browser can open.
  if (ctx.state !== "needs_password" || item.removedAt) return null;
  const links = await db.select({ id: schema.folders.id, token: schema.folders.shareToken, pw: schema.folders.sharePasswordHash })
    .from(schema.folderItems).innerJoin(schema.folders, eq(schema.folderItems.folderId, schema.folders.id))
    .where(and(eq(schema.folderItems.itemId, itemId), isNotNull(schema.folders.shareToken)));
  const jar = await cookies();
  const ok = links.some((l) => !l.pw || verify(jar.get(linkCookie(l.id))?.value, env.SESSION_SECRET) === linkGrant(l.id, l.token!, l.pw));
  return ok ? { item, collection, visitor: ctx.visitor, admin: false } : null;
}

export const ADMIN_VISITOR_EMAIL = "photographer@admin.local";

/** The admin's own "visitor" row, so the photographer can star while previewing. */
export async function adminVisitor(galleryId: string, create: boolean): Promise<Visitor | null> {
  const where = and(eq(schema.visitors.collectionId, galleryId), eq(schema.visitors.email, ADMIN_VISITOR_EMAIL));
  const found = await db.query.visitors.findFirst({ where });
  if (found || !create) return found ?? null;
  const [row] = await db.insert(schema.visitors).values({ collectionId: galleryId, email: ADMIN_VISITOR_EMAIL, name: "Photographer" })
    .onConflictDoUpdate({ target: [schema.visitors.collectionId, schema.visitors.email], set: { lastSeenAt: new Date() } }).returning();
  return row;
}
