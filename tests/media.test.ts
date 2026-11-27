import { describe, it, expect } from "vitest";
import sharp from "sharp";
import exifReader from "exif-reader";
import { convert, readMetaFromImage, makeDerivatives } from "@/lib/media";

async function sampleJpeg(): Promise<Buffer> {
  return sharp({ create: { width: 4000, height: 3000, channels: 3, background: { r: 200, g: 100, b: 50 } } })
    .withIccProfile("p3")
    .withExif({
      IFD0: { Copyright: "(c) Test Studio", Artist: "Mebi", Make: "Nikon", Model: "Z6" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "6/1 27/1 0/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 23/1 0/1" },
    })
    .jpeg().toBuffer();
}

describe("convert", () => {
  it("keeps copyright/camera + colour profile, strips GPS", async () => {
    const src = await sampleJpeg();
    const srcExif = exifReader((await sharp(src).metadata()).exif!) as Record<string, unknown>;
    expect(srcExif.GPSInfo).toBeTruthy(); // sanity: the source really has GPS

    const meta = await readMetaFromImage(src);
    expect(meta).toMatchObject({ Copyright: "(c) Test Studio", Artist: "Mebi", Make: "Nikon", Model: "Z6" });

    const out = await convert(src, "jpeg", "full", meta);
    const m = await sharp(out).metadata();
    expect(m.format).toBe("jpeg");
    expect(m.width).toBe(4000);
    expect(m.icc).toBeTruthy();
    const exif = exifReader(m.exif!) as { Image?: Record<string, unknown>; GPSInfo?: unknown };
    expect(exif.Image?.Copyright).toBe("(c) Test Studio");
    expect(exif.GPSInfo).toBeUndefined();
  });

  it("web size fits inside 2048px", async () => {
    const out = await convert(await sampleJpeg(), "webp", "web", {});
    const m = await sharp(out).metadata();
    expect(m.format).toBe("webp");
    expect(Math.max(m.width!, m.height!)).toBe(2048);
  });

  it("PNG output", async () => {
    const out = await convert(await sampleJpeg(), "png", "web", {});
    expect((await sharp(out).metadata()).format).toBe("png");
  });

  it("does not enlarge small images", async () => {
    const small = await sharp({ create: { width: 800, height: 600, channels: 3, background: "#fff" } }).jpeg().toBuffer();
    const m = await sharp(await convert(small, "jpeg", "web", {})).metadata();
    expect(m.width).toBe(800);
  });
});

describe("thumbnails", () => {
  it("makes a thumb and preview and reports oriented size", async () => {
    const d = await makeDerivatives(await sampleJpeg());
    const t = await sharp(d.thumb).metadata();
    expect(Math.max(t.width!, t.height!)).toBe(480);
    expect(d.width).toBe(4000);
    expect(d.height).toBe(3000);
  });
});
