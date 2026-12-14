"use server";

import bcrypt from "bcryptjs";
import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { adminVisitor, clientIp, ensureVisitor, getGalleryContext, grantPassword } from "@/lib/access";
import { passwordAttemptAllowed, recordFailedAttempt } from "@/lib/ratelimit";

export type FormState = { error?: string } | undefined;

export async function submitPassword(slug: string, _prev: FormState, form: FormData): Promise<FormState> {
  const ctx = await getGalleryContext(slug);
  const g = ctx.gallery;
  if (!g || !g.passwordHash) return { error: "Gallery not found" };
  const ip = await clientIp();
  if (!(await passwordAttemptAllowed(ip, g.id))) return { error: "Too many attempts. Please wait 15 minutes and try again." };
  const ok = await bcrypt.compare(String(form.get("password") ?? ""), g.passwordHash);
  if (!ok) {
    await recordFailedAttempt(ip, g.id);
    return { error: "Wrong password" };
  }
  await grantPassword(g);
  redirect(`/g/${slug}`);
}

async function requireVisitorContext(slug: string) {
  const ctx = await getGalleryContext(slug);
  if (ctx.state !== "ok" || !ctx.gallery) throw new Error("Not allowed");
  return ctx;
}

async function itemInGallery(itemId: string, galleryId: string) {
  return db.query.mediaItems.findFirst({ where: and(eq(schema.mediaItems.id, itemId), eq(schema.mediaItems.collectionId, galleryId)) });
}

/** The visitor stars are saved under: the client, or "Photographer" when the admin is previewing. */
async function starringVisitor(slug: string) {
  const ctx = await requireVisitorContext(slug);
  if (!ctx.gallery!.starsEnabled) throw new Error("Starring is not available");
  const visitor = ctx.visitor ?? (ctx.admin ? (await adminVisitor(ctx.gallery!.id, true))! : await ensureVisitor(ctx.gallery!.id, null));
  return { ctx, visitor };
}

export async function toggleStar(slug: string, itemId: string): Promise<{ starred: boolean; count: number }> {
  const { ctx, visitor } = await starringVisitor(slug);
  if (!(await itemInGallery(itemId, ctx.gallery!.id))) throw new Error("Not found");
  const where = and(eq(schema.stars.visitorId, visitor.id), eq(schema.stars.itemId, itemId));
  const existing = await db.query.stars.findFirst({ where });
  if (existing) await db.delete(schema.stars).where(where);
  else await db.insert(schema.stars).values({ visitorId: visitor.id, itemId }).onConflictDoNothing();
  const count = await db.$count(schema.stars, eq(schema.stars.itemId, itemId));
  return { starred: !existing, count };
}

/** Star or unstar many photos at once. Returns the new star count per photo. */
export async function setStars(slug: string, itemIds: string[], starred: boolean): Promise<Record<string, number>> {
  const { ctx, visitor } = await starringVisitor(slug);
  const ids = (await db.select({ id: schema.mediaItems.id }).from(schema.mediaItems)
    .where(and(eq(schema.mediaItems.collectionId, ctx.gallery!.id), inArray(schema.mediaItems.id, itemIds.slice(0, 5000))))).map((r) => r.id);
  if (!ids.length) return {};
  if (starred) await db.insert(schema.stars).values(ids.map((itemId) => ({ visitorId: visitor.id, itemId }))).onConflictDoNothing();
  else await db.delete(schema.stars).where(and(eq(schema.stars.visitorId, visitor.id), inArray(schema.stars.itemId, ids)));
  const counts: Record<string, number> = Object.fromEntries(ids.map((id) => [id, 0]));
  for (const r of await db.select({ itemId: schema.stars.itemId, n: sql<number>`count(*)::int` }).from(schema.stars).where(inArray(schema.stars.itemId, ids)).groupBy(schema.stars.itemId)) counts[r.itemId] = r.n;
  return counts;
}

export async function addComment(slug: string, itemId: string, form: FormData) {
  const ctx = await requireVisitorContext(slug);
  if (!ctx.gallery!.commentsEnabled && !ctx.admin) throw new Error("Comments are off");
  const body = String(form.get("body") ?? "").trim().slice(0, 4000);
  if (!body || !(await itemInGallery(itemId, ctx.gallery!.id))) return;
  const asAdmin = ctx.admin && !ctx.visitor;
  let visitorId: string | null = null;
  if (!asAdmin) {
    // Clients are anonymous; the first comment asks for a name, remembered for this browser.
    const visitor = await ensureVisitor(ctx.gallery!.id, ctx.visitor);
    const name = String(form.get("name") ?? "").trim().slice(0, 80);
    if (name && name !== visitor.name) await db.update(schema.visitors).set({ name }).where(eq(schema.visitors.id, visitor.id));
    visitorId = visitor.id;
  }
  await db.insert(schema.comments).values({ itemId, body, visitorId, isAdmin: asAdmin, readByAdmin: asAdmin });
  revalidatePath(`/g/${slug}/i/${itemId}`);
}

async function ownComment(slug: string, commentId: string, opts: { adminMayActOnAny: boolean }) {
  const ctx = await requireVisitorContext(slug);
  const c = await db.query.comments.findFirst({ where: eq(schema.comments.id, commentId) });
  if (!c) throw new Error("Not found");
  const item = await itemInGallery(c.itemId, ctx.gallery!.id);
  if (!item) throw new Error("Not found");
  const mine = ctx.visitor ? c.visitorId === ctx.visitor.id : ctx.admin && c.isAdmin;
  if (!mine && !(opts.adminMayActOnAny && ctx.admin)) throw new Error("Not your comment");
  return c;
}

export async function editComment(slug: string, commentId: string, form: FormData) {
  const c = await ownComment(slug, commentId, { adminMayActOnAny: false });
  const body = String(form.get("body") ?? "").trim().slice(0, 4000);
  if (!body) return;
  await db.update(schema.comments).set({ body, editedAt: new Date(), readByAdmin: c.isAdmin }).where(eq(schema.comments.id, commentId));
  revalidatePath(`/g/${slug}/i/${c.itemId}`);
}

export async function deleteComment(slug: string, commentId: string) {
  const c = await ownComment(slug, commentId, { adminMayActOnAny: true });
  await db.delete(schema.comments).where(eq(schema.comments.id, commentId));
  revalidatePath(`/g/${slug}/i/${c.itemId}`);
}
