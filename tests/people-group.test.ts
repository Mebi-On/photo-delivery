/**
 * Grouping checked on fingerprints the real face model produced (in a browser)
 * from 7 test photos: 3 women photographed in 3 shots (cropped, mirrored,
 * darker), plus 7 other people who each appear once.
 */
import { describe, expect, it } from "vitest";
import faces from "./fixtures/real-faces.json";
import { groupFaces } from "@/lib/people-group";

const people = (clusters: string[][]) =>
  clusters.map((ids) => ids.map((id) => faces.find((f) => f.id === id)!.person));

describe("grouping real face fingerprints", () => {
  it("at the default strictness finds the 3 repeat people, with no strangers mixed in", () => {
    const { clusters } = groupFaces(faces, [], 0.5);
    const repeat = people(clusters).filter((c) => c.length > 1);
    expect(repeat.map((c) => [...new Set(c)]).sort()).toEqual([["L"], ["M"], ["R"]]);
    expect(repeat.map((c) => c.length).sort()).toEqual([2, 2, 3]);
    // Everyone else stays on their own.
    for (const c of people(clusters).filter((c) => c.length === 1)) expect(c[0] === null || ["L", "M", "R"].includes(c[0])).toBe(true);
  });

  it("never puts one person twice in the same photo", () => {
    for (const t of [0.42, 0.5, 0.58]) {
      for (const c of groupFaces(faces, [], t).clusters) {
        const photos = c.map((id) => faces.find((f) => f.id === id)!.itemId);
        expect(new Set(photos).size).toBe(photos.length);
      }
    }
  });

  it("a confirmed person picks up a new photo of themselves but not a lookalike", () => {
    const L = faces.filter((f) => f.person === "L");
    const anchor = { id: "ada", descriptors: L.slice(0, 2).map((f) => f.descriptor), itemIds: new Set(L.slice(0, 2).map((f) => f.itemId)) };
    const others = faces.filter((f) => f.person !== "L");
    const { toAnchor } = groupFaces([L[2], ...others], [anchor], 0.5);
    expect([...toAnchor.keys()]).toEqual([L[2].id]);
  });
});
