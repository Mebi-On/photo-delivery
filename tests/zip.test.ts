import { describe, it, expect } from "vitest";
import { Readable } from "node:stream";
import JSZip from "jszip";
import { buildZip } from "@/lib/zip";
import type { Entry } from "@/lib/download-plan";

async function collect(s: NodeJS.ReadableStream): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const c of s) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
}

describe("buildZip", () => {
  it("streams entries in order, from streams and buffers, with folders", async () => {
    const entries: Entry[] = [
      { itemId: "1", name: "Ceremony/a.jpg", source: "drive", fileId: "f1", bytes: 5 },
      { itemId: "2", name: "b.png", source: "convert", format: "png", bytes: 5 },
    ];
    const opened: string[] = [];
    const progress: number[] = [];
    const archive = buildZip(entries, async (e) => {
      opened.push(e.name);
      return e.source === "drive" ? Readable.from([Buffer.from("hello")]) : Buffer.from("world");
    }, { onProgress: (n) => progress.push(n) });

    const zip = await JSZip.loadAsync(await collect(archive));
    expect(await zip.file("Ceremony/a.jpg")!.async("string")).toBe("hello");
    expect(await zip.file("b.png")!.async("string")).toBe("world");
    expect(opened).toEqual(["Ceremony/a.jpg", "b.png"]);
    expect(progress).toEqual([1, 2]);
  });

  it("fetches sources one at a time (no flood of open Drive connections)", async () => {
    let open = 0, maxOpen = 0;
    const entries: Entry[] = Array.from({ length: 20 }, (_, i) => ({ itemId: `${i}`, name: `${i}.jpg`, source: "drive", fileId: `${i}`, bytes: 1 }));
    const archive = buildZip(entries, async () => {
      open++; maxOpen = Math.max(maxOpen, open);
      const s = Readable.from([Buffer.alloc(1000)]);
      s.on("end", () => open--);
      return s;
    });
    const zip = await JSZip.loadAsync(await collect(archive));
    expect(Object.keys(zip.files)).toHaveLength(20);
    expect(maxOpen).toBeLessThanOrEqual(2);
  });

  it("a file that can't be fetched is skipped and listed inside the ZIP", async () => {
    const archive = buildZip(
      [{ itemId: "1", name: "a.jpg", source: "drive", fileId: "x", bytes: 1 }, { itemId: "2", name: "b.jpg", source: "drive", fileId: "y", bytes: 1 }],
      async (e) => { if (e.itemId === "1") throw new Error("drive down"); return Buffer.from("B"); },
    );
    const text = (await collect(archive)).toString("latin1");
    expect(text).toContain("b.jpg");
    expect(text).toContain("_could-not-download.txt");
    expect(text).toContain("a.jpg: drive down");
  });
});
