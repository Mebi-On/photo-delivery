/**
 * Group by person + folder share links, against a real Postgres.
 * Face fingerprints are synthetic here (the real model is checked in the browser test).
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import EmbeddedPostgres from "embedded-postgres";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

// A fake cookie jar and admin switch so access rules can be checked outside Next.
const jar = vi.hoisted(() => ({ map: new Map<string, string>(), admin: false }));
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (k: string) => (jar.map.has(k) ? { value: jar.map.get(k)! } : undefined),
    set: (k: string, v: string) => { jar.map.set(k, v); },
  }),
  headers: async () => new Headers(),
}));
vi.mock("@/lib/auth", () => ({ isAdmin: async () => jar.admin, requireAdmin: async () => {} }));

let pg: EmbeddedPostgres;
let m: {
  db: typeof import("@/db"); people: typeof import("@/lib/people"); folders: typeof import("@/lib/folders");
  access: typeof import("@/lib/access"); admin: typeof import("@/lib/admin-data");
};

beforeAll(async () => {
  process.env.SESSION_SECRET ??= "test-secret-test-secret-test-secret-1234";
  const port = 56000 + Math.floor(Math.random() * 1000);
  pg = new EmbeddedPostgres({ databaseDir: mkdtempSync(path.join(tmpdir(), "pgpeople-")), user: "postgres", password: "pw", port, persistent: false, createPostgresUser: process.getuid?.() === 0, onLog: () => {} });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("photo");
  process.env.DATABASE_URL = `postgres://postgres:pw@localhost:${port}/photo`;
  const db = await import("@/db");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  await migrate(db.db, { migrationsFolder: "./drizzle" });
  m = { db, people: await import("@/lib/people"), folders: await import("@/lib/folders"), access: await import("@/lib/access"), admin: await import("@/lib/admin-data") };
}, 120_000);

afterAll(async () => {
  await m?.db.pool.end();
  await pg?.stop();
});

// Seeded random so the test is the same every run.
let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
const gauss = () => Math.sqrt(-2 * Math.log(rand() + 1e-12)) * Math.cos(2 * Math.PI * rand());
const base = () => Array.from({ length: 128 }, () => (rand() - 0.5) * 0.2);
const P = { A: base(), B: base(), C: base(), D: base() };
const face = (who: keyof typeof P, x = 0.1) => ({ x, y: 0.2, w: 0.1, h: 0.15, score: 0.95, descriptor: P[who].map((v) => v + gauss() * 0.02) });

async function addPhoto(galleryId: string, name: string) {
  const { db, schema } = m.db;
  const [row] = await db.insert(schema.mediaItems).values({
    collectionId: galleryId, itemKey: name, section: "", baseName: name.replace(/\.\w+$/, ""), driveFileId: `d-${galleryId}-${name}`, fileName: name, mimeType: "image/jpeg", size: 1, modifiedTime: "t1", kind: "IMAGE",
  }).returning();
  return row.id;
}

describe("group by person", () => {
  let g = "";
  const photo: Record<string, string> = {};

  it("finds the people in a group photo and each of their other photos", async () => {
    const { db, schema } = m.db;
    const [row] = await db.insert(schema.collections).values({ type: "GALLERY", slug: "wedding", name: "Wedding", driveFolderId: "root", passwordHash: "x" }).returning();
    g = row.id;
    for (const n of ["group", "a", "b", "ab", "d", "landscape"]) photo[n] = await addPhoto(g, `${n}.jpg`);
    expect((await m.people.pendingScan(g)).length).toBe(6);

    await m.people.saveScan(g, photo.group, [face("A", 0.1), face("B", 0.4), face("C", 0.7)]);
    await m.people.saveScan(g, photo.a, [face("A")]);
    await m.people.saveScan(g, photo.b, [face("B")]);
    await m.people.saveScan(g, photo.ab, [face("A", 0.1), face("B", 0.5)]);
    await m.people.saveScan(g, photo.d, [face("D")]);
    await m.people.saveScan(g, photo.landscape, []);
    expect(await m.people.pendingScan(g)).toEqual([]);

    await m.people.regroup(g);
    const people = await m.people.listPeople(g);
    const counts = people.map((p) => p.photoCount).sort();
    expect(counts).toEqual([1, 1, 3, 3]); // A and B in 3 photos; C and D in one each
    const a = people.find((p) => p.itemIds.includes(photo.a))!;
    expect(a.itemIds.sort()).toEqual([photo.group, photo.a, photo.ab].sort());
  });

  it("Create folders: one per person in 2+ photos, hidden from clients; One-offs for the rest", async () => {
    const r = await m.people.createPeopleFolders(g);
    expect(r.created).toBe(2);
    const folders = await m.folders.listFolders(g);
    const person = folders.filter((f) => f.kind === "person");
    expect(person).toHaveLength(2);
    expect(person.every((f) => !f.visibleToClient)).toBe(true);
    expect(person.every((f) => f.itemIds.includes(photo.group))).toBe(true); // group photo in both, not copied
    const oneOffs = folders.find((f) => f.kind === "oneoffs")!;
    expect(oneOffs.name).toBe("One-offs");
    expect(oneOffs.itemIds).toEqual([photo.d]); // C is only in the group photo, which is already filed; landscape has no faces
    const { db, schema } = m.db;
    expect(await db.$count(schema.mediaItems)).toBe(6); // nothing copied
  });

  it("renaming a person renames their folder, and the other way round", async () => {
    const a = (await m.people.listPeople(g)).find((p) => p.itemIds.includes(photo.a))!;
    await m.people.renamePerson(a.id, "Ada");
    let f = (await m.folders.listFolders(g)).find((x) => x.id === a.folderId)!;
    expect(f.name).toBe("Ada");
    await m.folders.renameFolder(f.id, "Ada O.");
    expect((await m.people.listPeople(g)).find((p) => p.id === a.id)!.name).toBe("Ada O.");
    f = (await m.folders.listFolders(g)).find((x) => x.id === a.folderId)!;
    expect(f.name).toBe("Ada O.");
  });

  it("'Not this person' takes a photo out of their folder and it stays out after regrouping", async () => {
    const a = (await m.people.listPeople(g)).find((p) => p.name === "Ada O.")!;
    const wrong = a.faces.find((x) => x.itemId === photo.ab)!;
    await m.people.removeFace(wrong.id);
    await m.people.regroup(g);
    const f = (await m.folders.listFolders(g)).find((x) => x.id === a.folderId)!;
    expect(f.itemIds).not.toContain(photo.ab);
    expect(f.itemIds).toContain(photo.a);
  });

  it("new photos after a resync join the people already found", async () => {
    photo.a2 = await addPhoto(g, "a2.jpg");
    expect((await m.people.pendingScan(g)).map((r) => r.id)).toEqual([photo.a2]);
    await m.people.saveScan(g, photo.a2, [face("A")]);
    await m.people.regroup(g);
    const ada = (await m.people.listPeople(g)).find((p) => p.name === "Ada O.")!;
    expect(ada.itemIds).toContain(photo.a2);
    expect((await m.folders.listFolders(g)).find((x) => x.id === ada.folderId)!.itemIds).toContain(photo.a2);
  });

  it("Rescan to use outfits keeps names and 'not this person' fixes", async () => {
    const { db, schema } = m.db;
    const { eq, isNull, and } = await import("drizzle-orm");
    await db.update(schema.faces).set({ outfit: null }).where(eq(schema.faces.collectionId, g)); // as if scanned before outfits existed
    expect((await m.people.scanStats(g)).oldScans).toBeGreaterThan(0);
    const n = await m.people.markOldScansForRescan(g);
    expect(n).toBeGreaterThan(0);
    const before = await db.select().from(schema.faces).where(eq(schema.faces.itemId, photo.ab));
    // Same faces again, now with outfits, boxes slightly shifted.
    const outfit = new Array(24).fill(0).map((_, i) => (i === 5 ? 1 : 0));
    for (const it of (await m.people.pendingScan(g)).map((r) => r.id)) {
      const old = await db.select().from(schema.faces).where(eq(schema.faces.itemId, it));
      await m.people.saveScan(g, it, old.map((f) => ({ x: f.x + 0.005, y: f.y, w: f.w, h: f.h, score: f.score, descriptor: f.descriptor, outfit })));
    }
    await m.people.regroup(g);
    const after = await db.select().from(schema.faces).where(eq(schema.faces.itemId, photo.ab));
    expect(after.map((f) => [f.personId, f.pinned]).sort()).toEqual(before.map((f) => [f.personId, f.pinned]).sort());
    expect(await db.$count(schema.faces, and(eq(schema.faces.collectionId, g), isNull(schema.faces.outfit)))).toBe(0);
    expect((await m.people.scanStats(g)).oldScans).toBe(0);
    expect((await m.people.listPeople(g)).find((p) => p.name === "Ada O.")!.itemIds).toContain(photo.a2);
  });

  it("merging two people merges their folders", async () => {
    const list = await m.people.listPeople(g);
    const ada = list.find((p) => p.name === "Ada O.")!;
    const d = list.find((p) => p.itemIds.includes(photo.d))!;
    await m.people.mergePeople(d.id, ada.id);
    const after = await m.people.listPeople(g);
    expect(after.find((p) => p.id === d.id)).toBeUndefined();
    const f = (await m.folders.listFolders(g)).find((x) => x.id === ada.folderId)!;
    expect(f.itemIds).toContain(photo.d);
    expect((await m.folders.listFolders(g)).find((x) => x.kind === "oneoffs")!.itemIds).not.toContain(photo.d);
  });

  it("deleting a person's folder by hand makes them unnamed again", async () => {
    const b = (await m.people.listPeople(g)).find((p) => p.itemIds.includes(photo.b))!;
    await m.folders.deleteFolder(b.folderId!);
    const again = (await m.people.listPeople(g)).find((p) => p.id === b.id)!;
    expect(again.name).toBeNull();
    expect(again.folderId).toBeNull();
    expect(again.photoCount).toBe(3);
  });

  it("Forget face data wipes fingerprints but keeps the folders", async () => {
    const before = (await m.folders.listFolders(g)).length;
    await m.people.forgetFaces(g);
    const { db, schema } = m.db;
    expect(await db.$count(schema.faces)).toBe(0);
    expect(await db.$count(schema.people)).toBe(0);
    expect((await m.folders.listFolders(g)).length).toBe(before);
    expect((await m.people.pendingScan(g)).length).toBe(7);
  });

  it("face data is deleted with the gallery", async () => {
    const { db, schema } = m.db;
    await m.people.saveScan(g, photo.a, [face("A")]);
    await m.people.regroup(g);
    expect(await db.$count(schema.faces)).toBeGreaterThan(0);
    const { eq } = await import("drizzle-orm");
    await db.delete(schema.collections).where(eq(schema.collections.id, g));
    expect(await db.$count(schema.faces)).toBe(0);
    expect(await db.$count(schema.people)).toBe(0);
  });
});

describe("folder share links", () => {
  let g = "";
  let folderId = "";
  let inside = "";
  let outside = "";

  it("a link shows only its folder, even when the gallery has a password", async () => {
    jar.map.clear();
    const { db, schema } = m.db;
    const [row] = await db.insert(schema.collections).values({ type: "GALLERY", slug: "event", name: "Event", driveFolderId: "r2", passwordHash: "$2a$10$abcdefghijklmnopqrstuuv8eY0bJ4yC6vq0V0y2b0zqf2vZf4a3e" }).returning();
    g = row.id;
    inside = await addPhoto(g, "in.jpg");
    outside = await addPhoto(g, "out.jpg");
    const f = await m.folders.createFolder(g, "Ada", [inside]);
    folderId = f.id;

    // No link yet: nothing to open.
    expect((await m.access.getGalleryContext("~doesnotexist123")).state).toBe("not_found");
    const token = await m.folders.enableShareLink(folderId);
    expect(token).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(await m.folders.enableShareLink(folderId)).toBe(token); // stays the same while on

    const ctx = await m.access.getGalleryContext(`~${token}`);
    expect(ctx.state).toBe("ok"); // no link password by default, gallery password not needed
    expect(ctx.scope?.folderName).toBe("Ada");
    expect(m.access.inScope(ctx, inside)).toBe(true);
    expect(m.access.inScope(ctx, outside)).toBe(false);

    // The whole gallery is still locked for this browser.
    expect((await m.access.getGalleryContext("event")).state).toBe("needs_password");
    expect(await m.access.itemAccess(inside)).not.toBeNull();
    expect(await m.access.itemAccess(outside)).toBeNull();
  });

  it("an optional link password locks it until entered", async () => {
    await m.folders.setSharePassword(folderId, "sunflower");
    const token = (await m.folders.getFolder(folderId))!.shareToken!;
    expect((await m.access.getGalleryContext(`~${token}`)).state).toBe("needs_password");
    expect(await m.access.itemAccess(inside)).toBeNull();
    const f = (await m.folders.getFolder(folderId))!;
    await m.access.grantLinkPassword(f.id, token, f.sharePasswordHash);
    expect((await m.access.getGalleryContext(`~${token}`)).state).toBe("ok");
    expect(await m.access.itemAccess(inside)).not.toBeNull();
    await m.folders.setSharePassword(folderId, "");
  });

  it("making a new link stops the old one; turning it off stops it entirely", async () => {
    const old = (await m.folders.getFolder(folderId))!.shareToken!;
    const fresh = await m.folders.regenerateShareLink(folderId);
    expect(fresh).not.toBe(old);
    expect((await m.access.getGalleryContext(`~${old}`)).state).toBe("not_found");
    expect((await m.access.getGalleryContext(`~${fresh}`)).state).toBe("ok");
    await m.folders.disableShareLink(folderId);
    expect((await m.access.getGalleryContext(`~${fresh}`)).state).toBe("not_found");
    expect(await m.access.itemAccess(inside)).toBeNull();
  });

  it("follows the gallery's expiry", async () => {
    const token = await m.folders.enableShareLink(folderId);
    const { db, schema } = m.db;
    const { eq } = await import("drizzle-orm");
    await db.update(schema.collections).set({ expiresAt: new Date(Date.now() - 1000) }).where(eq(schema.collections.id, g));
    expect((await m.access.getGalleryContext(`~${token}`)).state).toBe("expired");
    expect(await m.access.itemAccess(inside)).toBeNull();
    await db.update(schema.collections).set({ expiresAt: null }).where(eq(schema.collections.id, g));
  });

  it("people who came through a link show in admin as 'Guest N · via Ada link'", async () => {
    const v = await m.access.ensureVisitor(g, null, folderId);
    const data = (await m.admin.galleryAdminData(g))!;
    expect(data.visitors.find((x) => x.id === v.id)!.label).toBe("Guest 1 · via Ada link");
  });
});
