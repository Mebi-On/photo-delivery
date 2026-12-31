/** The download route end to end, with Google Drive and the database mocked. */
import { describe, it, expect, vi, beforeAll } from "vitest";
import { Readable } from "node:stream";
import sharp from "sharp";

let jpegBytes: Buffer;
const item = (id: string, kind: string, fileName: string) => ({
  id, collectionId: "g1", kind, fileName, baseName: fileName.replace(/\.\w+$/, ""), section: "", driveFileId: `d-${id}`, size: 1000,
  rawDriveFileId: null, rawFileName: null, rawSize: null, mimeType: "", modifiedTime: "t", removedAt: null,
});
const items = [item("a", "IMAGE", "A.jpg"), item("b", "IMAGE", "B.jpg"), item("r", "RAW", "DSC_1.NEF")];
const gallery = { id: "g1", slug: "s", name: "Ogbodo", downloadsEnabled: true, allowedFormats: ["original", "original_raw", "jpeg", "png", "webp"] };

vi.mock("@/lib/access", () => ({
  getGalleryContext: async () => ({ state: "ok", gallery, visitor: null, admin: true, scope: null }),
  ensureVisitor: async () => ({ id: "v1" }), inScope: () => true, keyBase: (s: string) => `/g/${s}`,
}));
vi.mock("@/db", () => ({ db: { insert: () => ({ values: async () => {} }) }, schema: { downloadLogs: {}, downloadJobs: {} } }));
vi.mock("@/lib/load-items", () => ({ loadItemsForDownload: async (_g: string, ids: string[]) => items.filter((i) => ids.includes(i.id)) }));
vi.mock("@/lib/jobs", () => ({ workerEnabled: () => false, enqueueZip: async () => {} }));
const DriveErrorClass = vi.hoisted(() => class DriveError extends Error { name = "DriveError"; });
vi.mock("@/lib/drive", () => ({
  DriveError: DriveErrorClass,
  streamFile: async () => ({ status: 200, headers: {}, body: Readable.from([jpegBytes]) }),
  readFileRange: async (_id: string, start: number, len: number) => jpegBytes.subarray(start, start + len),
  downloadFile: async () => jpegBytes,
  driveThumbnail: async () => jpegBytes,
}));

async function download(ids: string[], format: string, extra: Record<string, string> = {}) {
  const { POST } = await import("@/app/api/g/[slug]/download/route");
  const form = new FormData();
  ids.forEach((id) => form.append("itemIds", id));
  form.set("format", format); form.set("size", "full");
  for (const [k, v] of Object.entries(extra)) form.set(k, v);
  const res = await POST(new Request("http://x/api/g/s/download", { method: "POST", body: form }), { params: Promise.resolve({ slug: "s" }) });
  return { res, body: Buffer.from(await res.arrayBuffer()) };
}

beforeAll(async () => { jpegBytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#c33" } }).jpeg().toBuffer(); });

describe("download route", () => {
  it("one photo, original: the file itself", async () => {
    const { res, body } = await download(["a"], "original");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("A.jpg");
    expect(body.equals(jpegBytes)).toBe(true);
  });
  it("one RAW photo as JPEG", async () => {
    const { res, body } = await download(["r"], "jpeg");
    expect(res.status).toBe(200);
    expect((await sharp(body).metadata()).format).toBe("jpeg");
  });
  it("one RAW photo, original", async () => {
    const { res } = await download(["r"], "original");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-disposition")).toContain("DSC_1.NEF");
  });
  it("several photos: a ZIP", async () => {
    const { res, body } = await download(["a", "b", "r"], "original");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/zip");
    expect(body.subarray(0, 2).toString()).toBe("PK");
  });
  it("tells the page when the file has started", async () => {
    const { res } = await download(["a"], "original", { dlToken: "abc123" });
    expect(res.headers.get("set-cookie")).toContain("dl_done_abc123=1");
  });
});

describe("when Google Drive fails", () => {
  it("a single file shows a readable page instead of a bare 500", async () => {
    const drive = await import("@/lib/drive");
    const spy = vi.spyOn(drive, "streamFile").mockRejectedValueOnce(new DriveErrorClass("Google Drive is limiting downloads of this file right now"));
    const { res, body } = await download(["a"], "original");
    expect(res.status).toBe(502);
    expect(res.headers.get("content-type")).toContain("text/html");
    expect(body.toString()).toContain("Google Drive is limiting downloads");
    spy.mockRestore();
  });
  it("a ZIP skips the file that failed and lists it inside", async () => {
    const drive = await import("@/lib/drive");
    const spy = vi.spyOn(drive, "streamFile").mockRejectedValueOnce(new Error("Drive said no")).mockImplementation(async () => ({ status: 200, headers: {}, body: Readable.from([jpegBytes]) }));
    const { res, body } = await download(["a", "b"], "original");
    expect(res.status).toBe(200);
    const text = body.toString("latin1");
    expect(text).toContain("_could-not-download.txt");
    expect(text).toContain("A.jpg: Drive said no");
    expect(text).toContain("B.jpg");
    spy.mockRestore();
  });
});
