import { cookies, headers } from "next/headers";
import { and, eq } from "drizzle-orm";
import { db, schema } from "@/db";
import type { Collection, MediaItem, Visitor } from "@/db/schema";
import { sign, verify } from "./signed";
import { env, config } from "./env";
import { galleryState, passwordVersion, type GalleryState } from "./access-rules";
import { isAdmin } from "./auth";

const pwCookie = (id: string) => `pw_${id}`;
const visCookie = (id: string) => `vis_${id}`;
const DAY = 24 * 3600_000;
/** Secure cookies only when the site is served over https (Safari drops them on http://localhost). */
const secureCookies = () => (process.env.APP_URL ?? "").startsWith("https://");

export interface GalleryContext {
  state: GalleryState;
  gallery: Collection | null;
  visitor: Visitor | null;
  admin: boolean;
}

export async function getGalleryContext(slug: string): Promise<GalleryContext> {
  const gallery = (await db.query.collections.findFirst({ where: eq(schema.collections.slug, slug) })) ?? null;
  const admin = await isAdmin();
  if (!gallery) return { state: "not_found", gallery: null, visitor: null, admin };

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
  return { state, gallery, visitor, admin };
}

export async function grantPassword(gallery: Collection) {
  (await cookies()).set(pwCookie(gallery.id), sign(`${gallery.id}:${passwordVersion(gallery.passwordHash)}`, env.SESSION_SECRET, config.passwordCookieDays * DAY), {
    httpOnly: true, sameSite: "lax", secure: secureCookies(), maxAge: config.passwordCookieDays * 86400, path: "/",
  });
}

/** This browser's visitor for a gallery, created on first need (stars, comments). Server actions only. */
export async function ensureVisitor(galleryId: string, existing: Visitor | null): Promise<Visitor> {
  if (existing) return existing;
  const [row] = await db.insert(schema.visitors).values({ collectionId: galleryId }).returning();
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
  if (ctx.state !== "ok") return null;
  if (item.removedAt && !ctx.admin) return null;
  return { item, collection, visitor: ctx.visitor, admin: ctx.admin };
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
