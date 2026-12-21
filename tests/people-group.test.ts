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
    const anchor = { id: "ada", faces: L.slice(0, 2) };
    const others = faces.filter((f) => f.person !== "L");
    const { toAnchor } = groupFaces([L[2], ...others], [anchor], 0.5);
    expect([...toAnchor.keys()]).toEqual([L[2].id]);
  });
});

// ---------- outfits ----------
import outfitFaces from "./fixtures/real-outfits.json";
import { OUTFIT_SAME } from "@/lib/people-group";

function pairs(L: { id: string; who: string }[], clusters: string[][]) {
  const g = new Map<string, number>(); clusters.forEach((c, k) => c.forEach((id) => g.set(id, k)));
  let found = 0, missed = 0, wrong = 0;
  for (let i = 0; i < L.length; i++) for (let j = i + 1; j < L.length; j++) {
    const together = g.get(L[i].id) === g.get(L[j].id);
    if (L[i].who === L[j].who) together ? found++ : missed++; else if (together) wrong++;
  }
  return { recall: found / (found + missed), wrong };
}

describe("outfits help with close calls", () => {
  // 42 photos: 6 group shots, each also cropped, mirrored, tinted, shrunk and blurred,
  // with the real face model's fingerprints and the real outfit measure.
  it("on real photos, finds more of each person at the default with no extra wrong matches", () => {
    const facesOnly = pairs(outfitFaces, groupFaces(outfitFaces.map((f) => ({ ...f, outfit: null })), [], 0.5).clusters);
    const withOutfit = pairs(outfitFaces, groupFaces(outfitFaces, [], 0.5).clusters);
    expect(withOutfit.recall).toBeGreaterThan(facesOnly.recall + 0.02);
    expect(withOutfit.wrong).toBeLessThanOrEqual(facesOnly.wrong);
  });

  const v = (seed: number) => Array.from({ length: 128 }, (_, i) => Math.sin(seed * 31 + i * 7) * 0.05);
  const shift = (a: number[], by: number) => { const d = by / Math.sqrt(a.length); return a.map((x) => x + d); }; // moves exactly `by` away
  const red = [0, 0, 0, 0, 0.9, 0.1, ...new Array(18).fill(0)];
  const blue = [0, 0, 0, 0, ...new Array(12).fill(0), 0.9, 0.1, ...new Array(6).fill(0)];
  const face = (id: string, itemId: string, desc: number[], outfit: number[] | null, event = "day:1") => ({ id, itemId, score: 0.9, descriptor: desc, outfit, event });

  it("a borderline face joins when the outfit matches at the same event, and is marked 👕", () => {
    const r = groupFaces([face("a", "p1", v(1), red), face("b", "p2", shift(v(1), 0.53), red)], [], 0.5);
    expect(r.clusters).toHaveLength(1);
    expect([...r.viaOutfit]).toEqual(["b"]);
  });

  it("the same outfit on another day doesn't count", () => {
    const r = groupFaces([face("a", "p1", v(1), red, "day:1"), face("b", "p2", shift(v(1), 0.53), red, "day:2")], [], 0.5);
    expect(r.clusters).toHaveLength(2);
  });

  it("matching outfits (bridesmaids) can't vouch for anyone", () => {
    const r = groupFaces([
      face("a", "p1", v(1), red), face("x", "p1", v(9), red), // two people in red in one photo
      face("b", "p2", shift(v(1), 0.53), red),
    ], [], 0.5);
    expect(r.clusters.find((c) => c.includes("b"))).toEqual(["b"]);
  });

  it("a close face in clearly different clothes at the same event is kept apart; a strong one isn't", () => {
    expect(groupFaces([face("a", "p1", v(1), red), face("b", "p2", shift(v(1), 0.46), blue)], [], 0.5).clusters).toHaveLength(2);
    expect(groupFaces([face("a", "p1", v(1), red), face("b", "p2", shift(v(1), 0.3), blue)], [], 0.5).clusters).toHaveLength(1);
  });

  it("an outfit never joins faces that are far apart", () => {
    expect(groupFaces([face("a", "p1", v(1), red), face("b", "p2", shift(v(1), 0.7), red)], [], 0.5).clusters).toHaveLength(2);
    expect(OUTFIT_SAME).toBeLessThan(0.3);
  });
});
