import { describe, it, expect } from "vitest";
import { planItems, reconcile, type DriveFile, type ExistingItem } from "@/lib/sync-plan";
import { sortItems } from "@/lib/order";

let n = 0;
const f = (name: string, section = "", extra: Partial<DriveFile> = {}): DriveFile =>
  ({ id: `id-${name}-${section}-${n++}`, name, mimeType: "", size: 100, modifiedTime: "t1", section, ...extra });

describe("planItems", () => {
  it("ignores non-media files", () => {
    expect(planItems([f("contract.pdf"), f("notes.txt"), f("DSC_1.xmp")])).toEqual([]);
  });
  it("pairs JPEG + RAW with the same name in the same folder", () => {
    const items = planItems([f("DSC_1.JPG"), f("DSC_1.NEF")]);
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ kind: "IMAGE", fileName: "DSC_1.JPG", rawFileName: "DSC_1.NEF" });
  });
  it("does not pair across folders", () => {
    expect(planItems([f("DSC_1.JPG", "A"), f("DSC_1.NEF", "B")])).toHaveLength(2);
  });
  it("RAW alone is a RAW item", () => {
    expect(planItems([f("DSC_2.CR3")])[0]).toMatchObject({ kind: "RAW", rawDriveFileId: null });
  });
  it("HEIC pairs with RAW and is classed HEIC", () => {
    expect(planItems([f("IMG.heic"), f("IMG.dng")])[0]).toMatchObject({ kind: "HEIC", rawFileName: "IMG.dng" });
  });
  it("keeps Live Photo video separate from its still", () => {
    const items = planItems([f("IMG_1.HEIC"), f("IMG_1.MOV")]);
    expect(items.map((i) => i.kind).sort()).toEqual(["HEIC", "VIDEO"]);
  });
  it("keeps extra same-name files as separate items with stable keys", () => {
    const items = planItems([f("a.jpg"), f("a.png"), f("a.nef"), f("a.dng")]);
    expect(items).toHaveLength(3);
    expect(new Set(items.map((i) => i.itemKey)).size).toBe(3);
  });
  it("sections come from folder paths", () => {
    expect(planItems([f("x.jpg", "Ceremony/Family")])[0].section).toBe("Ceremony/Family");
  });
});

describe("reconcile", () => {
  const planned = planItems([f("a.jpg"), f("b.jpg")]);
  const asExisting = (p: (typeof planned)[number], over: Partial<ExistingItem> = {}): ExistingItem => ({
    id: `e-${p.itemKey}`, itemKey: p.itemKey, driveFileId: p.driveFileId, modifiedTime: p.modifiedTime,
    rawDriveFileId: p.rawDriveFileId, fileName: p.fileName, removedAt: null, ...over,
  });

  it("inserts new items", () => {
    expect(reconcile([], planned).inserts).toHaveLength(2);
  });
  it("does nothing when unchanged", () => {
    const r = reconcile(planned.map((p) => asExisting(p)), planned);
    expect(r).toEqual({ inserts: [], updates: [], removals: [] });
  });
  it("updates edited files", () => {
    const r = reconcile([asExisting(planned[0], { modifiedTime: "old" }), asExisting(planned[1])], planned);
    expect(r.updates.map((u) => u.id)).toEqual([`e-${planned[0].itemKey}`]);
  });
  it("marks missing items removed (keeping their rows)", () => {
    const r = reconcile(planned.map((p) => asExisting(p)), [planned[0]]);
    expect(r.removals).toEqual([`e-${planned[1].itemKey}`]);
  });
  it("restores items that come back", () => {
    const r = reconcile([asExisting(planned[0], { removedAt: new Date() }), asExisting(planned[1])], planned);
    expect(r.updates).toHaveLength(1);
  });
  it("adding a RAW to an existing JPEG updates the same item", () => {
    const withRaw = planItems([f("a.jpg"), f("a.nef")]);
    const r = reconcile([asExisting({ ...withRaw[0], rawDriveFileId: null })], withRaw);
    expect(r.inserts).toHaveLength(0);
    expect(r.updates).toHaveLength(1);
  });
});

describe("ordering", () => {
  it("natural sort by section then filename", () => {
    const sorted = sortItems([
      { section: "B", fileName: "1.jpg" }, { section: "A", fileName: "DSC_10.jpg" }, { section: "A", fileName: "DSC_2.jpg" },
    ]);
    expect(sorted.map((s) => `${s.section}/${s.fileName}`)).toEqual(["A/DSC_2.jpg", "A/DSC_10.jpg", "B/1.jpg"]);
  });
});

describe("duplicates", () => {
  it("hides the same file uploaded twice (same folder, name and size)", () => {
    const items = planItems([f("A.JPG", "", { size: 500 }), f("A.JPG", "", { size: 500 }), f("A.JPG", "", { size: 500 })]);
    expect(items).toHaveLength(1);
  });
  it("keeps same-name files that differ in size or folder", () => {
    expect(planItems([f("A.JPG", "", { size: 500 }), f("A.JPG", "", { size: 501 })])).toHaveLength(2);
    expect(planItems([f("A.JPG", "x", { size: 500 }), f("A.JPG", "y", { size: 500 })])).toHaveLength(2);
  });
});
