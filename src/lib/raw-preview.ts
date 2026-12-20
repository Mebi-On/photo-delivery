/**
 * Find the full-size JPEG preview that cameras embed in RAW files, reading only
 * the bytes needed (header, directory entries, then the JPEG itself). Pure
 * JavaScript, so it works on Vercel where exiftool isn't available.
 *
 * Handles TIFF-based RAW files (NEF, NRW, CR2, ARW, SR2, DNG, PEF, ERF, 3FR,
 * IIQ, RW2, ORF, SRW, KDC, MRW-style TIFFs) and Fujifilm RAF.
 * Not handled: Canon CR3 (different container); callers fall back to other methods.
 */
import sharp from "sharp";
import type { KeptMeta } from "./media";

export interface ByteSource {
  /** Read `length` bytes at `start` (may return fewer at end of file). */
  read(start: number, length: number): Promise<Buffer>;
}

/** Caches 64 KB blocks so the many small directory reads cost few requests. */
export class BlockCache implements ByteSource {
  private blocks = new Map<number, Promise<Buffer>>();
  constructor(private inner: ByteSource, private blockSize = 64 * 1024) {}
  async read(start: number, length: number): Promise<Buffer> {
    if (length > this.blockSize * 4) return this.inner.read(start, length); // big reads (the JPEG itself) go straight through
    const first = Math.floor(start / this.blockSize), last = Math.floor((start + length - 1) / this.blockSize);
    const parts: Buffer[] = [];
    for (let b = first; b <= last; b++) {
      if (!this.blocks.has(b)) this.blocks.set(b, this.inner.read(b * this.blockSize, this.blockSize));
      parts.push(await this.blocks.get(b)!);
    }
    const all = Buffer.concat(parts);
    const offset = start - first * this.blockSize;
    return all.subarray(offset, offset + length);
  }
}

export function bufferSource(buf: Buffer): ByteSource {
  return { read: async (s, l) => buf.subarray(s, s + l) };
}

interface Candidate { offset: number; length: number }
export interface RawPreview { image: Buffer; meta: KeptMeta; orientation: number }

const TYPE_SIZE: Record<number, number> = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8, 13: 4 };
const MAX_JPEG = 40 * 1024 * 1024;

async function tiffCandidates(src: ByteSource, base: number): Promise<{ candidates: Candidate[]; orientation: number; meta: KeptMeta } | null> {
  const head = await src.read(base, 16);
  if (head.length < 8) return null;
  const order = head.toString("latin1", 0, 2);
  if (order !== "II" && order !== "MM") return null;
  const le = order === "II";
  const u16 = (b: Buffer, o: number) => (le ? b.readUInt16LE(o) : b.readUInt16BE(o));
  const u32 = (b: Buffer, o: number) => (le ? b.readUInt32LE(o) : b.readUInt32BE(o));
  const magic = u16(head, 2);
  // 42 = TIFF, ORF uses 0x4F52/0x5352, RW2 uses 0x55
  if (![42, 0x4f52, 0x5352, 0x55].includes(magic)) return null;

  const candidates: Candidate[] = [];
  const meta: KeptMeta = {};
  let orientation = 1;
  const seen = new Set<number>();

  /** Values of an entry (numbers), reading out-of-line data when it doesn't fit in 4 bytes. */
  const values = async (entry: Buffer, type: number, count: number): Promise<number[]> => {
    const size = (TYPE_SIZE[type] ?? 1) * count;
    const data = size <= 4 ? entry.subarray(8, 12) : await src.read(base + u32(entry, 8), Math.min(size, 4096));
    const out: number[] = [];
    for (let i = 0; i < Math.min(count, 1024); i++) {
      if (type === 3) out.push(u16(data, i * 2));
      else if (type === 4 || type === 13 || type === 9) out.push(u32(data, i * 4));
      else out.push(data[i]);
    }
    return out;
  };
  const ascii = async (entry: Buffer, count: number): Promise<string | undefined> => {
    const data = count <= 4 ? entry.subarray(8, 8 + count) : await src.read(base + u32(entry, 8), Math.min(count, 256));
    const s = data.toString("latin1").replace(/\0.*$/s, "").trim();
    return s || undefined;
  };

  const walk = async (offset: number, depth: number, isIfd0: boolean) => {
    for (let hops = 0; offset && hops < 12 && !seen.has(offset) && depth < 4; hops++) {
      seen.add(offset);
      const countBuf = await src.read(base + offset, 2);
      if (countBuf.length < 2) return;
      const n = u16(countBuf, 0);
      if (n === 0 || n > 500) return;
      const dir = await src.read(base + offset + 2, n * 12 + 4);
      const tags = new Map<number, Buffer>();
      for (let i = 0; i < n; i++) tags.set(u16(dir, i * 12), dir.subarray(i * 12, i * 12 + 12));
      const get = async (tag: number) => {
        const e = tags.get(tag);
        return e ? values(e, u16(e, 2), u32(e, 4)) : null;
      };

      if (isIfd0 && hops === 0) {
        const o = await get(0x0112);
        if (o?.[0]) orientation = o[0];
        for (const [tag, key] of [[0x010f, "Make"], [0x0110, "Model"], [0x8298, "Copyright"], [0x013b, "Artist"]] as const) {
          const e = tags.get(tag);
          if (e && u16(e, 2) === 2) meta[key] = await ascii(e, u32(e, 4));
        }
      }

      // Classic embedded JPEG pointer
      const jOff = await get(0x0201), jLen = await get(0x0202);
      if (jOff?.[0] && jLen?.[0]) candidates.push({ offset: jOff[0], length: jLen[0] });
      // JPEG stored as a single strip (CR2 main preview, DNG previews)
      const comp = await get(0x0103);
      if (comp && (comp[0] === 6 || comp[0] === 7)) {
        const so = await get(0x0111), sc = await get(0x0117);
        if (so?.length === 1 && sc?.length === 1) candidates.push({ offset: so[0], length: sc[0] });
      }
      // Panasonic RW2 keeps the preview in tag 0x002E as raw bytes
      const rw2 = tags.get(0x002e);
      if (rw2) candidates.push({ offset: u32(rw2, 8), length: u32(rw2, 4) });

      // Sub-directories (NEF/DNG/ARW full-size previews live here)
      const subs = await get(0x014a);
      if (subs) for (const s of subs) await walk(s, depth + 1, false);

      offset = u32(dir, n * 12); // next IFD in the chain
    }
  };

  await walk(u32(head, 4), 0, true);
  return { candidates: candidates.map((c) => ({ offset: base + c.offset, length: c.length })), orientation, meta };
}

async function rafCandidates(src: ByteSource): Promise<Candidate[] | null> {
  const head = await src.read(0, 96);
  if (head.toString("latin1", 0, 15) !== "FUJIFILMCCD-RAW") return null;
  return [{ offset: head.readUInt32BE(84), length: head.readUInt32BE(88) }];
}

/** Returns the largest embedded JPEG that actually decodes, rotated upright. */
export async function extractEmbeddedPreview(source: ByteSource): Promise<RawPreview | null> {
  const src = new BlockCache(source);
  let candidates: Candidate[] = [];
  let orientation = 1;
  let meta: KeptMeta = {};

  const raf = await rafCandidates(src);
  if (raf) {
    candidates = raf;
    // RAF also wraps a TIFF/EXIF block inside its JPEG; orientation comes from the JPEG itself.
  } else {
    const t = await tiffCandidates(src, 0);
    if (!t) return null;
    ({ candidates, orientation, meta } = t);
  }

  const unique = [...new Map(candidates.filter((c) => c.length > 1000 && c.length < MAX_JPEG).map((c) => [c.offset, c])).values()]
    .sort((a, b) => b.length - a.length);

  for (const c of unique) {
    const bytes = await src.read(c.offset, c.length);
    if (bytes[0] !== 0xff || bytes[1] !== 0xd8) continue; // not a JPEG
    try {
      const m = await sharp(bytes, { failOn: "error" }).metadata();
      if (m.format !== "jpeg" || !m.width || m.width < 160) continue;
      // Embedded previews usually carry no orientation of their own; apply the RAW's.
      const fromJpeg = m.orientation && m.orientation > 1 ? m.orientation : 0;
      const o = fromJpeg || orientation;
      const angle = o === 6 ? 90 : o === 8 ? 270 : o === 3 ? 180 : 0;
      const image = fromJpeg ? await sharp(bytes).rotate().jpeg({ quality: 95 }).toBuffer()
        : angle ? await sharp(bytes).rotate(angle).jpeg({ quality: 95 }).toBuffer() : bytes;
      return { image, meta, orientation: o };
    } catch { /* e.g. lossless-JPEG raw data in a DNG: not a preview, try the next */ }
  }
  return null;
}
