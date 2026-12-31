"use server";

import bcrypt from "bcryptjs";
import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { db, schema } from "@/db";
import { requireAdmin } from "@/lib/auth";
import { deleteObject } from "@/lib/storage";
import { folderAccessError, getFolder, parseFolderId } from "@/lib/drive";

import { slugify, uniqueSlug } from "@/lib/slug";
import { FORMATS } from "@/lib/download-plan";
import { PORTFOLIO_SETTING, requestPortfolioSync, requestSync, syncCollection } from "@/lib/sync";
import { workerEnabled } from "@/lib/jobs";

export type AdminFormState = { error?: string; ok?: string } | undefined;

function parseSettings(form: FormData) {
  const expires = String(form.get("expiresAt") ?? "");
  return {
    downloadsEnabled: form.get("downloadsEnabled") === "on",
    starsEnabled: form.get("starsEnabled") === "on",
    commentsEnabled: form.get("commentsEnabled") === "on",
    allowedFormats: form.getAll("allowedFormats").map(String).filter((f) => (FORMATS as readonly string[]).includes(f)),
    theme: ["light", "dark"].includes(String(form.get("theme"))) ? String(form.get("theme")) : "auto",
    // end of the chosen day
    expiresAt: expires ? new Date(`${expires}T23:59:59`) : null,
  };
}

export async function createGallery(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  const folderId = parseFolderId(String(form.get("folder") ?? ""));
  if (!name) return { error: "Name is required" };
  if (!folderId) return { error: "That doesn't look like a Google Drive folder link" };
  try { await getFolder(folderId); }
  catch { return { error: folderAccessError() }; }

  const slug = await uniqueSlug(slugify(String(form.get("slug") || name)));
  const password = String(form.get("password") ?? "");
  const [g] = await db.insert(schema.collections).values({
    type: "GALLERY", name, slug, driveFolderId: folderId,
    passwordHash: password ? await bcrypt.hash(password, 10) : null,
    ...parseSettings(form),
  }).returning();
  await requestSync(g.id).catch((e) => console.error("first sync failed", e)); // errors show on the gallery page
  redirect(`/admin/galleries/${g.id}`);
}

export async function updateGallery(id: string, _prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  await requireAdmin();
  const name = String(form.get("name") ?? "").trim();
  if (!name) return { error: "Name is required" };
  const slugInput = slugify(String(form.get("slug") ?? ""));
  const current = await db.query.collections.findFirst({ where: eq(schema.collections.id, id) });
  if (!current) return { error: "Not found" };
  const slug = slugInput === current.slug ? current.slug : await uniqueSlug(slugInput);

  let driveFolderId = current.driveFolderId;
  const folderInput = String(form.get("folder") ?? "").trim();
  if (folderInput) {
    const fid = parseFolderId(folderInput);
    if (!fid) return { error: "That doesn't look like a Google Drive folder link" };
    if (fid !== current.driveFolderId) {
      try { await getFolder(fid); } catch { return { error: folderAccessError() }; }
      driveFolderId = fid;
    }
  }
  const password = String(form.get("password") ?? "");
  const removePassword = form.get("removePassword") === "on";
  const passwordHash = removePassword ? null : password ? await bcrypt.hash(password, 10) : current.passwordHash;

  await db.update(schema.collections).set({ name, slug, driveFolderId, passwordHash, ...parseSettings(form) }).where(eq(schema.collections.id, id));
  if (driveFolderId !== current.driveFolderId) await requestSync(id).catch(() => {});
  revalidatePath(`/admin/galleries/${id}`);
  return { ok: "Saved" };
}

export async function resyncCollection(id: string) {
  await requireAdmin();
  await requestSync(id).catch(() => {}); // a failure is recorded on the gallery and shown
  revalidatePath(`/admin/galleries/${id}`);
}

/** Resync button on a gallery page: says what happened instead of failing quietly. */
export async function resyncNow(id: string): Promise<{ ok: boolean; message: string }> {
  await requireAdmin();
  try {
    if (workerEnabled()) {
      await requestSync(id);
      return { ok: true, message: "Sync queued: the background worker will run it shortly." };
    }
    const r = await syncCollection(id);
    const g = await db.query.collections.findFirst({ where: eq(schema.collections.id, id) });
    const rep = g?.syncReport;
    return { ok: true, message: `Synced${rep ? `: ${rep.driveFiles} Drive files → ${rep.items} photos & videos` : ""} (${r.added} new, ${r.updated} changed, ${r.removed} removed).` };
  } catch (e) {
    console.error("resync failed", e);
    return { ok: false, message: `Sync failed: ${e instanceof Error ? e.message : String(e)}` };
  } finally {
    revalidatePath(`/admin/galleries/${id}`);
  }
}

export async function deleteGallery(id: string) {
  await requireAdmin();
  // Free the stored previews first (the photos themselves stay in Drive).
  const keys = await db.select({ t: schema.mediaItems.thumbKey, p: schema.mediaItems.previewKey }).from(schema.mediaItems).where(eq(schema.mediaItems.collectionId, id));
  for (const k of keys.flatMap((r) => [r.t, r.p]).filter((x): x is string => !!x)) await deleteObject(k).catch(() => {});
  await db.delete(schema.collections).where(and(eq(schema.collections.id, id), eq(schema.collections.type, "GALLERY")));
  redirect("/admin");
}

export async function adminReply(itemId: string, galleryId: string, form: FormData) {
  await requireAdmin();
  const body = String(form.get("body") ?? "").trim().slice(0, 4000);
  if (!body) return;
  await db.insert(schema.comments).values({ itemId, body, isAdmin: true, readByAdmin: true });
  // replying counts as reading the thread
  await db.update(schema.comments).set({ readByAdmin: true }).where(eq(schema.comments.itemId, itemId));
  revalidatePath(`/admin/galleries/${galleryId}`);
}

export async function adminDeleteComment(commentId: string, galleryId: string) {
  await requireAdmin();
  await db.delete(schema.comments).where(eq(schema.comments.id, commentId));
  revalidatePath(`/admin/galleries/${galleryId}`);
}

export async function markAllRead(galleryId: string) {
  await requireAdmin();
  const ids = (await db.select({ id: schema.mediaItems.id }).from(schema.mediaItems).where(eq(schema.mediaItems.collectionId, galleryId))).map((r) => r.id);
  if (ids.length) await db.update(schema.comments).set({ readByAdmin: true }).where(inArray(schema.comments.itemId, ids));
  revalidatePath(`/admin/galleries/${galleryId}`);
  revalidatePath("/admin");
}

export async function setPortfolioFolder(_prev: AdminFormState, form: FormData): Promise<AdminFormState> {
  await requireAdmin();
  const fid = parseFolderId(String(form.get("folder") ?? ""));
  if (!fid) return { error: "That doesn't look like a Google Drive folder link" };
  try { await getFolder(fid); } catch { return { error: folderAccessError() }; }
  await db.insert(schema.settings).values({ key: PORTFOLIO_SETTING, value: fid }).onConflictDoUpdate({ target: schema.settings.key, set: { value: fid } });
  await requestPortfolioSync().catch((e) => console.error(e));
  revalidatePath("/admin/portfolio");
  return { ok: "Saved and synced." };
}

export async function resyncPortfolio() {
  await requireAdmin();
  await requestPortfolioSync().catch((e) => console.error(e));
  revalidatePath("/admin/portfolio");
}

export async function updateAlbums(form: FormData) {
  await requireAdmin();
  const albums = await db.select({ id: schema.collections.id }).from(schema.collections).where(eq(schema.collections.type, "ALBUM"));
  for (const { id } of albums) {
    const order = Number(form.get(`order_${id}`));
    const cover = String(form.get(`cover_${id}`) ?? "") || null;
    await db.update(schema.collections).set({ sortOrder: Number.isFinite(order) ? order : 0, coverItemId: cover }).where(eq(schema.collections.id, id));
  }
  revalidatePath("/admin/portfolio");
  revalidatePath("/portfolio");
}
