import { describe, it, expect, beforeAll } from "vitest";
import { Readable } from "node:stream";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

beforeAll(() => {
  process.env.STORAGE_DRIVER = "local";
  process.env.STORAGE_DIR = mkdtempSync(path.join(tmpdir(), "store-"));
});

describe("local storage", () => {
  it("writes, streams, reads back and deletes", async () => {
    const s = await import("@/lib/storage");
    await s.putObject("thumbs/a.webp", Buffer.from("thumb"), "image/webp");
    await s.putStream("zips/j.zip", Readable.from([Buffer.from("zip")]), "application/zip");
    const t = await s.getObject("thumbs/a.webp");
    expect(t.length).toBe(5);
    expect(t.contentType).toBe("image/webp");
    expect(await new Response(t.body).text()).toBe("thumb");
    expect(await new Response((await s.getObject("zips/j.zip")).body).text()).toBe("zip");
    await s.deleteObject("thumbs/a.webp");
    await expect(s.getObject("thumbs/a.webp")).rejects.toThrow();
  });
  it("refuses keys that escape the folder", async () => {
    const s = await import("@/lib/storage");
    await expect(s.putObject("../evil", Buffer.from("x"), "x")).rejects.toThrow("Invalid storage key");
  });
});
