/**
 * Image/video processing: reading HEIC and RAW, thumbnails, format conversion.
 * Tools used: sharp (images), heif-dec/heif-convert (HEIC), exiftool (RAW previews + metadata), ffmpeg (video frames).
 */
import sharp from "sharp";
import exifReader from "exif-reader";
import { spawn } from "node:child_process";
import { mkdtemp, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { config } from "./env";
import { extOf } from "./media-types";

export type OutputFormat = "jpeg" | "png" | "webp";
export type OutputSize = "full" | "web";

/** Metadata we carry into converted files. GPS is deliberately absent. */
export interface KeptMeta {
  Copyright?: string;
  Artist?: string;
  Make?: string;
  Model?: string;
  DateTime?: string;
}

async function withTemp<T>(fn: (dir: string) => Promise<T>): Promise<T> {
  const dir = await mkdtemp(path.join(tmpdir(), "pd-"));
  try { return await fn(dir); } finally { await rm(dir, { recursive: true, force: true }); }
}

function run(cmd: string, args: string[], opts: { stdout?: boolean } = {}): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args);
    const out: Buffer[] = [];
    let err = "";
    p.stdout.on("data", (d) => { if (opts.stdout) out.push(d); });
    p.stderr.on("data", (d) => { err += d; if (err.length > 4000) err = err.slice(-4000); });
    p.on("error", reject);
    p.on("close", (code) => code === 0 ? resolve(Buffer.concat(out)) : reject(new Error(`${cmd} exited ${code}: ${err.slice(-500)}`)));
  });
}

// ---------- metadata ----------

function str(v: unknown): string | undefined {
  if (v == null) return undefined;
  if (Array.isArray(v)) return v.join(", ") || undefined;
  if (v instanceof Date) return v.toISOString().replace("T", " ").slice(0, 19).replace(/-/g, ":");
  const s = String(v).replace(/\0/g, "").trim();
  return s || undefined;
}

/** Read keepable EXIF fields from a JPEG/PNG/WebP/TIFF buffer. */
export async function readMetaFromImage(buf: Buffer): Promise<KeptMeta> {
  try {
    const { exif } = await sharp(buf, { failOn: "none" }).metadata();
    if (!exif) return {};
    const e = exifReader(exif) as { Image?: Record<string, unknown> };
    const img = e.Image ?? {};
    return { Copyright: str(img.Copyright), Artist: str(img.Artist), Make: str(img.Make), Model: str(img.Model), DateTime: str(img.DateTime) };
  } catch { return {}; }
}

let exiftoolMod: typeof import("exiftool-vendored") | null = null;
async function exiftool() {
  exiftoolMod ??= await import("exiftool-vendored");
  return exiftoolMod.exiftool;
}

export async function shutdownTools() {
  if (exiftoolMod) await exiftoolMod.exiftool.end();
}

async function readMetaWithExiftool(file: string): Promise<{ meta: KeptMeta; orientation: number }> {
  const tags = (await (await exiftool()).read(file)) as unknown as Record<string, unknown>;
  const o = tags.Orientation;
  const orientation = typeof o === "number" ? o
    : /90 CW/.test(String(o)) ? 6 : /270 CW|90 CCW/.test(String(o)) ? 8 : /180/.test(String(o)) ? 3 : 1;
  const dt = tags.DateTimeOriginal as { toString(): string } | undefined;
  return {
    meta: { Copyright: str(tags.Copyright), Artist: str(tags.Artist), Make: str(tags.Make), Model: str(tags.Model), DateTime: dt ? String(dt).slice(0, 19).replace("T", " ").replace(/-/g, ":") : undefined },
    orientation,
  };
}

// ---------- decoding special formats ----------

/** HEIC/HEIF → PNG buffer (sharp's prebuilt binaries cannot decode HEVC). */
export async function decodeHeic(buf: Buffer, fileName = "in.heic"): Promise<{ image: Buffer; meta: KeptMeta }> {
  return withTemp(async (dir) => {
    const input = path.join(dir, `in.${extOf(fileName) || "heic"}`);
    const output = path.join(dir, "out.png");
    await writeFile(input, buf);
    try { await run("heif-dec", [input, output]); }
    catch { await run("heif-convert", [input, output]); }
    const { meta } = await readMetaWithExiftool(input).catch(() => ({ meta: {} as KeptMeta }));
    // libheif already applies the HEIC rotation, so no orientation tag is needed.
    return { image: await readFile(output), meta };
  });
}

/**
 * RAW → the camera's embedded full-size JPEG preview (fast; looks like the camera JPEG).
 * We rotate it here because embedded previews usually lack the orientation tag.
 */
export async function extractRawPreview(buf: Buffer, fileName = "in.raw"): Promise<{ image: Buffer; meta: KeptMeta }> {
  return withTemp(async (dir) => {
    const input = path.join(dir, `in.${extOf(fileName) || "raw"}`);
    await writeFile(input, buf);
    const et = await exiftool();
    let preview: Buffer | null = null;
    for (const [fn, name] of [["extractJpgFromRaw", "a.jpg"], ["extractPreview", "b.jpg"], ["extractThumbnail", "c.jpg"]] as const) {
      const out = path.join(dir, name);
      try {
        await et[fn](input, out);
        const b = await readFile(out);
        if (b.length > 1000 && (!preview || b.length > preview.length)) preview = b;
        if (preview && preview.length > 500_000) break; // good enough: full-size preview found
      } catch { /* tag absent in this RAW */ }
    }
    if (!preview) throw new Error("No embedded preview found in RAW file");
    const { meta, orientation } = await readMetaWithExiftool(input).catch(() => ({ meta: {} as KeptMeta, orientation: 1 }));
    const angle = orientation === 6 ? 90 : orientation === 8 ? 270 : orientation === 3 ? 180 : 0;
    const image = angle ? await sharp(preview).rotate(angle).jpeg({ quality: 95 }).toBuffer() : preview;
    return { image, meta };
  });
}

/** First usable frame of a video as JPEG, read straight from a URL (no full download). */
export async function videoFrame(url: string, headers: Record<string, string> = {}): Promise<Buffer> {
  const h = Object.entries(headers).map(([k, v]) => `${k}: ${v}\r\n`).join("");
  const args = (ss: string) => ["-v", "error", ...(h ? ["-headers", h] : []), "-ss", ss, "-i", url, "-frames:v", "1", "-f", "image2pipe", "-vcodec", "mjpeg", "-"];
  let frame = await run("ffmpeg", args("1"), { stdout: true }).catch(() => Buffer.alloc(0));
  if (frame.length === 0) frame = await run("ffmpeg", args("0"), { stdout: true });
  return frame;
}

// ---------- outputs ----------

export async function makeDerivatives(source: Buffer): Promise<{ thumb: Buffer; preview: Buffer; width: number; height: number }> {
  const base = sharp(source, { failOn: "none" }).rotate();
  const meta = await base.clone().metadata();
  let width = meta.width ?? 0, height = meta.height ?? 0;
  if (meta.orientation && meta.orientation >= 5) [width, height] = [height, width];
  const [thumb, preview] = await Promise.all([
    base.clone().resize(config.thumbSize, config.thumbSize, { fit: "inside", withoutEnlargement: true }).webp({ quality: 72 }).toBuffer(),
    base.clone().resize(config.previewSize, config.previewSize, { fit: "inside", withoutEnlargement: true }).webp({ quality: 82 }).toBuffer(),
  ]);
  return { thumb, preview, width, height };
}

export const FORMAT_INFO: Record<OutputFormat, { ext: string; mime: string }> = {
  jpeg: { ext: "jpg", mime: "image/jpeg" },
  png: { ext: "png", mime: "image/png" },
  webp: { ext: "webp", mime: "image/webp" },
};

/**
 * Convert to the client's chosen format/size. Keeps the colour profile and
 * copyright/camera fields; strips everything else, including GPS.
 */
export async function convert(source: Buffer, format: OutputFormat, size: OutputSize, meta: KeptMeta): Promise<Buffer> {
  let img = sharp(source, { failOn: "none" }).rotate();
  if (size === "web") img = img.resize(config.webSize, config.webSize, { fit: "inside", withoutEnlargement: true });
  img = img.keepIccProfile();
  const ifd0 = Object.fromEntries(Object.entries(meta).filter(([, v]) => v)) as Record<string, string>;
  if (Object.keys(ifd0).length) img = img.withExif({ IFD0: ifd0 });
  if (format === "jpeg") return img.jpeg({ quality: 92, chromaSubsampling: "4:4:4" }).toBuffer();
  if (format === "png") return img.png({ compressionLevel: 6 }).toBuffer();
  return img.webp({ quality: 90 }).toBuffer();
}
