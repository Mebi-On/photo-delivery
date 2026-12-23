/** Listing a Drive folder: shortcuts are followed; things that can't be read are reported, not silently dropped. */
import { describe, it, expect, vi } from "vitest";

const FOLDER = "application/vnd.google-apps.folder";
const SHORTCUT = "application/vnd.google-apps.shortcut";
const tree: Record<string, object[]> = {
  root: [
    { id: "p1", name: "a.jpg", mimeType: "image/jpeg", size: "10", modifiedTime: "t" },
    { id: "s1", name: "b.jpg", mimeType: SHORTCUT, shortcutDetails: { targetId: "real-b" } },
    { id: "s2", name: "Day 2", mimeType: SHORTCUT, shortcutDetails: { targetId: "day2" } },
    { id: "s3", name: "private.jpg", mimeType: SHORTCUT, shortcutDetails: { targetId: "nope" } },
    { id: "d1", name: "Shot list", mimeType: "application/vnd.google-apps.document" },
    { id: "loop", name: "Back to top", mimeType: SHORTCUT, shortcutDetails: { targetId: "root" } },
  ],
  day2: [{ id: "p2", name: "c.jpg", mimeType: "image/jpeg", size: "20", modifiedTime: "t" }],
};
const targets: Record<string, object> = {
  "real-b": { id: "real-b", name: "IMG_b.jpg", mimeType: "image/jpeg", size: "30", modifiedTime: "t" },
  day2: { id: "day2", name: "Day 2", mimeType: FOLDER },
  root: { id: "root", name: "Gallery", mimeType: FOLDER },
};

vi.mock("@googleapis/drive", () => ({
  auth: { GoogleAuth: class {} },
  drive: () => ({
    files: {
      list: async ({ q }: { q: string }) => ({ data: { files: tree[q.match(/'([^']+)'/)![1]] ?? [] } }),
      get: async ({ fileId }: { fileId: string }) => {
        if (!targets[fileId]) throw new Error("404");
        return { data: targets[fileId] };
      },
    },
  }),
}));

describe("listFolderRecursive", () => {
  it("follows shortcuts to files and folders, and reports what it can't use", async () => {
    process.env.GOOGLE_API_KEY = "test";
    const { listFolderRecursive } = await import("@/lib/drive");
    const skipped: { name: string; reason: string }[] = [];
    const files = await listFolderRecursive("root", skipped as never);
    expect(files.map((f) => [f.id, f.name, f.section])).toEqual([
      ["p1", "a.jpg", ""],
      ["real-b", "b.jpg", ""], // the real file, under the shortcut's name
      ["p2", "c.jpg", "Day 2"],
    ]);
    expect(skipped.map((s) => s.name)).toEqual(["private.jpg", "Shot list"]);
  });
});
