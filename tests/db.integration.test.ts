/**
 * Runs the real SQL against a throwaway Postgres (embedded-postgres), with
 * Google Drive and the job queue mocked.
 */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import EmbeddedPostgres from "embedded-postgres";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { DriveFile } from "@/lib/sync-plan";

const drive = vi.hoisted(() => ({
  files: [] as DriveFile[],
  folders: [] as { id: string; name: string }[],
  fail: false,
}));
const queued = vi.hoisted(() => ({ thumbs: [] as string[], syncs: [] as string[], worker: true }));

vi.mock("@/lib/drive", () => ({
  listFolderRecursive: async () => { if (drive.fail) throw new Error("Drive says no"); return drive.files; },
  listSubfolders: async () => drive.folders,
}));
vi.mock("@/lib/jobs", () => ({
  workerEnabled: () => queued.worker,
  enqueuePortfolioSync: async () => {},
  enqueueThumbs: async (ids: string[]) => { queued.thumbs.push(...ids); },
  enqueueSync: async (id: string) => { queued.syncs.push(id); },
}));

const file = (name: string, section = "", modifiedTime = "t1"): DriveFile =>
  ({ id: `drive-${section}-${name}`, name, mimeType: "", size: 10, modifiedTime, section });

let pg: EmbeddedPostgres;
let m: {
  db: typeof import("@/db"); sync: typeof import("@/lib/sync"); data: typeof import("@/lib/gallery-data");
  admin: typeof import("@/lib/admin-data"); rl: typeof import("@/lib/ratelimit"); drizzle: typeof import("drizzle-orm");
  folders: typeof import("@/lib/folders");
};

beforeAll(async () => {
  const port = 55000 + Math.floor(Math.random() * 1000);
  pg = new EmbeddedPostgres({ databaseDir: mkdtempSync(path.join(tmpdir(), "pgit-")), user: "postgres", password: "pw", port, persistent: false, createPostgresUser: process.getuid?.() === 0, onLog: () => {} });
  await pg.initialise();
  await pg.start();
  await pg.createDatabase("photo");
  process.env.DATABASE_URL = `postgres://postgres:pw@localhost:${port}/photo`;
  const db = await import("@/db");
  const { migrate } = await import("drizzle-orm/node-postgres/migrator");
  await migrate(db.db, { migrationsFolder: "./drizzle" });
  m = { db, sync: await import("@/lib/sync"), data: await import("@/lib/gallery-data"), admin: await import("@/lib/admin-data"), rl: await import("@/lib/ratelimit"), drizzle: await import("drizzle-orm"), folders: await import("@/lib/folders") };
}, 120_000);

afterAll(async () => {
  await m?.db.pool.end();
  await pg?.stop();
});

describe("gallery sync against Postgres", () => {
  let galleryId = "";
  let visitorId = "";

  it("indexes a folder, pairs RAW+JPEG, queues thumbnails", async () => {
    const { db, schema } = m.db;
    const [g] = await db.insert(schema.collections).values({ type: "GALLERY", slug: "ada", name: "Ada", driveFolderId: "root" }).returning();
    galleryId = g.id;
    drive.files = [file("DSC_1.JPG", "Ceremony"), file("DSC_1.NEF", "Ceremony"), file("DSC_2.JPG", "Ceremony"), file("clip.mp4"), file("invoice.pdf")];
    const r = await m.sync.syncCollection(g.id);
    expect(r).toEqual({ added: 3, updated: 0, removed: 0 });
    // The gallery remembers why Drive's 5 files became 3 items.
    const saved = await db.query.collections.findFirst({ where: m.drizzle.eq(schema.collections.id, g.id) });
    expect(saved!.syncReport).toMatchObject({ driveFiles: 5, items: 3, rawAttached: [{ name: "DSC_1.NEF", to: "DSC_1.JPG" }], unsupported: [{ name: "invoice.pdf" }], duplicates: [], skipped: [] });
    expect(queued.thumbs).toHaveLength(3);
    const items = await m.data.loadGalleryItems(g.id, null);
    expect(items.map((i) => i.fileName)).toEqual(["clip.mp4", "DSC_1.JPG", "DSC_2.JPG"]);
    expect(items.find((i) => i.fileName === "DSC_1.JPG")!.hasRaw).toBe(true);
  });

  it("re-sync with no changes is a no-op and does not re-queue thumbnails that are done", async () => {
    const { db, schema } = m.db;
    const { eq, sql } = m.drizzle;
    // pretend the worker made thumbnails
    await db.update(schema.mediaItems).set({ thumbKey: "k", previewKey: "p", thumbFor: sql`${schema.mediaItems.modifiedTime}` }).where(eq(schema.mediaItems.collectionId, galleryId));
    queued.thumbs = [];
    expect(await m.sync.syncCollection(galleryId)).toEqual({ added: 0, updated: 0, removed: 0 });
    expect(queued.thumbs).toEqual([]);
  });

  it("stars and comments show up as counts; each visitor sees only their own star", async () => {
    const { db, schema } = m.db;
    const items = await m.data.loadGalleryItems(galleryId, null);
    const dsc1 = items.find((i) => i.fileName === "DSC_1.JPG")!;
    const [v1] = await db.insert(schema.visitors).values({ collectionId: galleryId, email: "ada@x.com", name: "Ada" }).returning();
    const [v2] = await db.insert(schema.visitors).values({ collectionId: galleryId, email: "tunde@x.com", name: "Tunde" }).returning();
    visitorId = v1.id;
    await db.insert(schema.stars).values([{ visitorId: v1.id, itemId: dsc1.id }, { visitorId: v2.id, itemId: dsc1.id }]);
    await db.insert(schema.comments).values({ itemId: dsc1.id, visitorId: v1.id, body: "Love this one" });

    const forAda = (await m.data.loadGalleryItems(galleryId, v1.id)).find((i) => i.id === dsc1.id)!;
    expect(forAda).toMatchObject({ starredByMe: true, starCount: 2, commentCount: 1 });
    const other = (await m.data.loadGalleryItems(galleryId, v1.id)).find((i) => i.fileName === "DSC_2.JPG")!;
    expect(other.starredByMe).toBe(false);
  });

  it("a photo deleted from Drive is hidden but its stars/comments are kept, and come back with it", async () => {
    const { db, schema } = m.db;
    const { eq } = m.drizzle;
    drive.files = drive.files.filter((f) => !f.name.startsWith("DSC_1"));
    expect((await m.sync.syncCollection(galleryId)).removed).toBe(1);
    const visible = await m.data.loadGalleryItems(galleryId, visitorId);
    expect(visible.map((i) => i.fileName)).not.toContain("DSC_1.JPG");
    expect(await db.$count(schema.stars, eq(schema.stars.visitorId, visitorId))).toBe(1);

    const csv = await m.admin.starsCsv(galleryId);
    expect(csv).not.toContain("DSC_1.JPG"); // stars on removed photos are hidden...
    const hidden = await m.admin.galleryAdminData(galleryId);
    expect(hidden!.starsByVisitor.size).toBe(0);
    const admin = await m.admin.galleryAdminData(galleryId);
    expect(admin!.stats).toMatchObject({ live: 2, removed: 1 });
    expect(admin!.comments[0].body).toBe("Love this one");

    drive.files.push(file("DSC_1.JPG", "Ceremony"), file("DSC_1.NEF", "Ceremony"));
    await m.sync.syncCollection(galleryId);
    const back = (await m.data.loadGalleryItems(galleryId, visitorId)).find((i) => i.fileName === "DSC_1.JPG")!;
    expect(back).toMatchObject({ starredByMe: true, starCount: 2, commentCount: 1 });
    expect(await m.admin.starsCsv(galleryId)).toContain('"DSC_1.JPG","DSC_1.NEF"'); // ...and come back with the photo
  });

  it("an edited file gets its thumbnail rebuilt", async () => {
    drive.files = drive.files.map((f) => (f.name === "DSC_2.JPG" ? { ...f, modifiedTime: "t2" } : f));
    queued.thumbs = [];
    expect((await m.sync.syncCollection(galleryId)).updated).toBe(1);
    expect(queued.thumbs).toHaveLength(1);
  });

  it("records Drive errors on the gallery", async () => {
    drive.fail = true;
    await expect(m.sync.syncCollection(galleryId)).rejects.toThrow("Drive says no");
    drive.fail = false;
    const g = await m.db.db.query.collections.findFirst({ where: m.drizzle.eq(m.db.schema.collections.id, galleryId) });
    expect(g!.syncError).toBe("Drive says no");
  });
});

describe("portfolio", () => {
  it("subfolders become albums; removed folders remove albums", async () => {
    const { db, schema } = m.db;
    const { eq } = m.drizzle;
    await db.insert(schema.settings).values({ key: m.sync.PORTFOLIO_SETTING, value: "pf" });
    drive.folders = [{ id: "f1", name: "Weddings" }, { id: "f2", name: "Portraits" }];
    await m.sync.syncPortfolio();
    let albums = await db.select().from(schema.collections).where(eq(schema.collections.type, "ALBUM"));
    expect(albums.map((a) => a.slug).sort()).toEqual(["portraits", "weddings"]);
    drive.folders = [{ id: "f1", name: "Weddings" }];
    await m.sync.syncPortfolio();
    albums = await db.select().from(schema.collections).where(eq(schema.collections.type, "ALBUM"));
    expect(albums.map((a) => a.slug)).toEqual(["weddings"]);
  });
});

describe("password rate limit", () => {
  it("blocks after 10 failures from one IP for one gallery", async () => {
    for (let i = 0; i < 9; i++) await m.rl.recordFailedAttempt("1.2.3.4", "g1");
    expect(await m.rl.passwordAttemptAllowed("1.2.3.4", "g1")).toBe(true);
    await m.rl.recordFailedAttempt("1.2.3.4", "g1");
    expect(await m.rl.passwordAttemptAllowed("1.2.3.4", "g1")).toBe(false);
    expect(await m.rl.passwordAttemptAllowed("5.6.7.8", "g1")).toBe(true);
    expect(await m.rl.passwordAttemptAllowed("1.2.3.4", "g2")).toBe(true);
  });
});

describe("admin queries", () => {
  it("gallery list counts photos, visitors and unread comments", async () => {
    const list = await m.admin.listGalleriesForAdmin();
    const ada = list.find((g) => g.slug === "ada")!;
    expect(ada).toMatchObject({ photos: 3, visitors: 2, unread: 1 });
    expect(list.find((g) => g.slug === "weddings")).toBeUndefined(); // albums aren't galleries
  });
});

describe("without a background worker (Vercel)", () => {
  it("portfolio albums are indexed straight away and no jobs are queued", async () => {
    const { db, schema } = m.db;
    const { eq } = m.drizzle;
    queued.worker = false;
    queued.syncs = []; queued.thumbs = [];
    drive.folders = [{ id: "f1", name: "Weddings" }, { id: "f3", name: "Events" }];
    drive.files = [file("e1.jpg"), file("e2.jpg")];
    await m.sync.syncPortfolio();
    const events = await db.query.collections.findFirst({ where: eq(schema.collections.slug, "events") });
    const items = await m.data.loadGalleryItems(events!.id, null);
    expect(items).toHaveLength(2);
    expect(queued.syncs).toEqual([]);
    expect(queued.thumbs).toEqual([]); // previews are made on first view instead
    queued.worker = true;
  });
});

describe("database storage (STORAGE_DRIVER=db)", () => {
  it("stores, reads back, overwrites and deletes previews in Postgres", async () => {
    process.env.STORAGE_DRIVER = "db";
    try {
      const s = await import("@/lib/storage");
      expect(s.storageDriver()).toBe("db");
      const img = Buffer.from([0x52, 0x49, 0x46, 0x46, 1, 2, 3, 4, 0, 255]);
      await s.putObject("thumbs/x.webp", img, "image/webp");
      let got = await s.getObject("thumbs/x.webp");
      expect(got.contentType).toBe("image/webp");
      expect(got.length).toBe(img.length);
      expect(Buffer.from(await new Response(got.body).arrayBuffer()).equals(img)).toBe(true);
      await s.putObject("thumbs/x.webp", Buffer.from("v2"), "image/webp");
      got = await s.getObject("thumbs/x.webp");
      expect(await new Response(got.body).text()).toBe("v2");
      await s.deleteObject("thumbs/x.webp");
      await expect(s.getObject("thumbs/x.webp")).rejects.toThrow("Not found");
    } finally {
      delete process.env.STORAGE_DRIVER;
    }
  });
});

describe("folders (same photo in several places, no copies)", () => {
  it("puts one photo in two folders without copying it, and keeps folders tidy", async () => {
    const { db, schema } = m.db;
    const { eq } = m.drizzle;
    const F = m.folders;
    const [g] = await db.insert(schema.collections).values({ type: "GALLERY", slug: "fold", name: "Fold", driveFolderId: "rootF" }).returning();
    queued.worker = false;
    drive.files = [file("a.jpg"), file("b.jpg"), file("c.jpg")];
    await m.sync.syncCollection(g.id);
    queued.worker = true;
    const items = await m.data.loadGalleryItems(g.id, null);
    const [a, b, c] = items.map((i) => i.id);
    const itemCount = async () => (await db.select().from(schema.mediaItems).where(eq(schema.mediaItems.collectionId, g.id))).length;
    const before = await itemCount();

    const picks = await F.createFolder(g.id, "  Album   picks ", [a, b]);
    const retouch = await F.createFolder(g.id, "To retouch", [b]);
    expect(picks.name).toBe("Album picks");
    let list = await F.listFolders(g.id);
    expect(list.map((f) => [f.name, f.itemIds.sort()])).toEqual([["Album picks", [a, b].sort()], ["To retouch", [b]]]);
    expect(await itemCount()).toBe(before); // nothing copied

    // adding twice is harmless; photos from another gallery are ignored
    const ada = await db.query.collections.findFirst({ where: eq(schema.collections.slug, "ada") });
    const other = (await m.data.loadGalleryItems(ada!.id, null))[0].id;
    expect(await F.addToFolder(retouch.id, [b, c, other])).toBe(2); // the other gallery's photo is refused
    list = await F.listFolders(g.id);
    expect(list[1].itemIds.sort()).toEqual([b, c].sort());

    // names are unique per gallery (any case), and renames are checked too
    await expect(F.createFolder(g.id, "album PICKS")).rejects.toThrow("already exists");
    await expect(F.renameFolder(retouch.id, "Album picks")).rejects.toThrow("already exists");
    await F.renameFolder(retouch.id, "Retouch");

    // removed from Drive → hidden from folders, membership kept, back when restored
    drive.files = [file("a.jpg"), file("c.jpg")];
    queued.worker = false; await m.sync.syncCollection(g.id);
    list = await F.listFolders(g.id);
    expect(list[0].itemIds).toEqual([a]);
    drive.files = [file("a.jpg"), file("b.jpg"), file("c.jpg")];
    await m.sync.syncCollection(g.id); queued.worker = true;
    list = await F.listFolders(g.id);
    expect(list[0].itemIds.sort()).toEqual([a, b].sort());

    // client sees only folders switched on
    expect(await F.listFolders(g.id, { clientVisibleOnly: true })).toEqual([]);
    await F.setFolderVisibility(picks.id, true);
    expect((await F.listFolders(g.id, { clientVisibleOnly: true })).map((f) => f.name)).toEqual(["Album picks"]);

    // removing from one folder leaves the other; deleting a folder keeps the photos
    await F.removeFromFolder(picks.id, [b]);
    list = await F.listFolders(g.id);
    expect(list[0].itemIds).toEqual([a]);
    expect(list[1].itemIds.sort()).toEqual([b, c].sort());
    await F.deleteFolder(picks.id);
    expect((await F.listFolders(g.id)).map((f) => f.name)).toEqual(["Retouch"]);
    expect(await itemCount()).toBe(before);
  });
});
