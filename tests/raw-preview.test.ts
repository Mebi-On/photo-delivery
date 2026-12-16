import { describe, it, expect } from "vitest";
import sharp from "sharp";
import { extractEmbeddedPreview, bufferSource, type ByteSource } from "@/lib/raw-preview";

const jpeg = (w: number, h: number, color: string) =>
  sharp({ create: { width: w, height: h, channels: 3, background: color } }).jpeg().toBuffer();

/** Minimal TIFF writer: enough to build RAW-like files for tests. */
function tiff(le: boolean, ifds: { entries: [number, number, number, number | Buffer][]; sub?: number }[], blobs: Buffer[], padding = 0) {
  // layout: header(8) | IFDs | blobs | padding
  const w16 = (b: Buffer, o: number, v: number) => (le ? b.writeUInt16LE(v, o) : b.writeUInt16BE(v, o));
  const w32 = (b: Buffer, o: number, v: number) => (le ? b.writeUInt32LE(v, o) : b.writeUInt32BE(v, o));
  const ifdSizes = ifds.map((d) => 2 + d.entries.length * 12 + 4);
  const ifdOffsets: number[] = []; let pos = 8;
  for (const s of ifdSizes) { ifdOffsets.push(pos); pos += s; }
  const blobOffsets: number[] = [];
  for (const bl of blobs) { blobOffsets.push(pos); pos += bl.length; }
  const out = Buffer.alloc(pos + padding);
  out.write(le ? "II" : "MM", 0, "latin1"); w16(out, 2, 42); w32(out, 4, ifdOffsets[0]);
  ifds.forEach((d, i) => {
    const o = ifdOffsets[i]; w16(out, o, d.entries.length);
    d.entries.forEach(([tag, type, count, val], k) => {
      const e = o + 2 + k * 12; w16(out, e, tag); w16(out, e + 2, type); w32(out, e + 4, count);
      // val: number literal, or {blob index} encoded as negative, or IFD index encoded as 1000+i
      let v = typeof val === "number" ? val : 0;
      if (typeof val === "number" && val <= -1) v = blobOffsets[-val - 1];
      if (typeof val === "number" && val >= 1000 && val < 2000) v = ifdOffsets[val - 1000];
      if (type === 3 && count === 1) w16(out, e + 8, v); else w32(out, e + 8, v);
    });
    w32(out, o + 2 + d.entries.length * 12, 0);
  });
  blobs.forEach((bl, i) => bl.copy(out, blobOffsets[i]));
  return out;
}

/** Counts how many bytes a reader pulls, to prove we don't download whole RAW files. */
function counting(buf: Buffer): ByteSource & { bytes: number } {
  const s = { bytes: 0, read: async (start: number, len: number) => { s.bytes += Math.min(len, Math.max(0, buf.length - start)); return buf.subarray(start, start + len); } };
  return s;
}

describe("embedded RAW previews", () => {
  it("NEF-style: picks the full-size preview in a SubIFD, skips the thumbnail and undecodable data, applies orientation", async () => {
    const big = await jpeg(1200, 800, "#c04040");
    const thumb = await jpeg(160, 120, "#4040c0");
    const fakeLossless = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xc3]), Buffer.alloc(3_000_000, 7)]); // looks like JPEG, isn't a preview
    const make = Buffer.from("NIKON CORPORATION\0", "latin1");
    const file = tiff(true, [
      { entries: [[0x010f, 2, make.length, -4], [0x0112, 3, 1, 6], [0x0201, 4, 1, -2], [0x0202, 4, 1, thumb.length], [0x014a, 4, 1, 1001]] },
      { entries: [[0x00fe, 4, 1, 1], [0x0201, 4, 1, -1], [0x0202, 4, 1, big.length]] },
      { entries: [[0x0103, 3, 1, 7], [0x0111, 4, 1, -3], [0x0117, 4, 1, fakeLossless.length]] },
    ], [big, thumb, fakeLossless, make], 25_000_000);
    // put the fake block in the SubIFD chain too: IFD1 -> next IFD2
    const src = counting(file);
    // link IFD1.next -> IFD2 manually
    const ifd1 = 8 + (2 + 5 * 12 + 4); const ifd2 = ifd1 + (2 + 3 * 12 + 4);
    file.writeUInt32LE(ifd2, ifd1 + 2 + 3 * 12);
    const r = await extractEmbeddedPreview(src);
    expect(r).not.toBeNull();
    const m = await sharp(r!.image).metadata();
    expect([m.width, m.height]).toEqual([800, 1200]); // rotated 90° from 1200×800
    expect(r!.meta.Make).toBe("NIKON CORPORATION");
    expect(src.bytes).toBeLessThan(4_000_000); // a ~29 MB file, only a few MB read
  });

  it("CR2-style: big-endian TIFF with the preview stored as a JPEG strip", async () => {
    const big = await jpeg(900, 600, "#40a040");
    const file = tiff(false, [{ entries: [[0x0103, 3, 1, 6], [0x0111, 4, 1, -1], [0x0117, 4, 1, big.length]] }], [big], 1_000_000);
    const r = await extractEmbeddedPreview(bufferSource(file));
    expect((await sharp(r!.image).metadata()).width).toBe(900);
  });

  it("RAF: reads the JPEG offset from the Fujifilm header", async () => {
    const big = await jpeg(640, 480, "#a0a040");
    const head = Buffer.alloc(100);
    head.write("FUJIFILMCCD-RAW 0201FF383501", 0, "latin1");
    head.writeUInt32BE(100, 84); head.writeUInt32BE(big.length, 88);
    const r = await extractEmbeddedPreview(bufferSource(Buffer.concat([head, big, Buffer.alloc(500_000)])));
    expect((await sharp(r!.image).metadata()).width).toBe(640);
  });

  it("returns null for files it doesn't understand (e.g. CR3) so callers can fall back", async () => {
    const cr3ish = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from("ftypcrx ", "latin1"), Buffer.alloc(1000)]);
    expect(await extractEmbeddedPreview(bufferSource(cr3ish))).toBeNull();
  });
});
