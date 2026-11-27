import { describe, it, expect } from "vitest";
import { planDownload, validateChoice, zipFileName, singleFileName, type PlanItem } from "@/lib/download-plan";

const item = (id: string, over: Partial<PlanItem> = {}): PlanItem => ({
  id, kind: "IMAGE", section: "", baseName: id, fileName: `${id}.JPG`, driveFileId: `d-${id}`, size: 1000,
  rawDriveFileId: null, rawFileName: null, rawSize: null, ...over,
});

describe("validateChoice", () => {
  it("only allows formats the gallery offers", () => {
    expect(validateChoice("png", "web", ["original", "png"])).toEqual({ format: "png", size: "web" });
    expect(validateChoice("png", "full", ["original"])).toBeNull();
    expect(validateChoice("bmp", "full", ["bmp"])).toBeNull();
    expect(validateChoice("jpeg", "huge", ["jpeg"])).toBeNull();
  });
});

describe("planDownload", () => {
  it("one item is a single download", () => {
    const p = planDownload([item("a")], "original");
    expect(p.mode).toBe("single");
    expect(singleFileName(p.entries[0])).toBe("a.JPG");
  });
  it("2+ items is a ZIP, keeping section folders", () => {
    const p = planDownload([item("a", { section: "Ceremony" }), item("b")], "jpeg");
    expect(p.mode).toBe("zip");
    expect(p.entries.map((e) => e.name)).toEqual(["Ceremony/a.jpg", "b.jpg"]);
  });
  it("original streams from Drive, converted formats convert", () => {
    expect(planDownload([item("a")], "original").entries[0].source).toBe("drive");
    expect(planDownload([item("a")], "webp").entries[0]).toMatchObject({ source: "convert", format: "webp", name: "a.webp" });
  });
  it("videos are always delivered as originals", () => {
    const p = planDownload([item("v", { kind: "VIDEO", fileName: "v.MOV" }), item("a")], "png");
    expect(p.entries[0]).toMatchObject({ source: "drive", name: "v.MOV" });
    expect(p.convertCount).toBe(1);
  });
  it("Original RAW uses the paired RAW, else falls back to the original", () => {
    const p = planDownload([item("a", { rawDriveFileId: "raw-a", rawFileName: "a.NEF", rawSize: 5000 }), item("b")], "original_raw");
    expect(p.entries[0]).toMatchObject({ source: "drive", fileId: "raw-a", name: "a.NEF" });
    expect(p.entries[1]).toMatchObject({ source: "drive", fileId: "d-b", name: "b.JPG" });
  });
  it("de-duplicates clashing names", () => {
    const p = planDownload([item("x", { baseName: "a" }), item("y", { baseName: "a" })], "jpeg");
    expect(p.entries.map((e) => e.name)).toEqual(["a.jpg", "a (2).jpg"]);
  });
  it("big converted downloads become a background job; originals never do", () => {
    const many = Array.from({ length: 101 }, (_, i) => item(`i${i}`));
    expect(planDownload(many, "jpeg").mode).toBe("job");
    expect(planDownload(many, "original").mode).toBe("zip");
    expect(planDownload(many.slice(0, 100), "jpeg").mode).toBe("zip");
  });
});

describe("zipFileName", () => {
  it("gallery name + date", () => {
    expect(zipFileName("Ada & Tunde Wedding!", new Date("2026-11-27T10:00:00Z"))).toBe("ada-tunde-wedding-2026-11-27.zip");
  });
});
