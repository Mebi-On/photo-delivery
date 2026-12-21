/**
 * Pure face grouping (no database), shared by the server and tests.
 *
 * Faces decide; outfits only settle the close calls, and only between photos
 * from the same event (same day, or same folder when there's no capture time):
 *   - strong face match            → same person, whatever they wear
 *   - near the threshold, below it → same person unless the outfit is clearly different
 *   - just above the threshold     → same person only if the outfit matches
 *   - anything further             → different people
 */
import { outfitDistance } from "./outfit";

export function distance(a: number[], b: number[]): number {
  let s = 0;
  for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += d * d; }
  return Math.sqrt(s);
}

function mean(vs: number[][]): number[] {
  const out = new Array(vs[0].length).fill(0);
  for (const v of vs) for (let i = 0; i < v.length; i++) out[i] += v[i];
  return out.map((x) => x / vs.length);
}

export interface FaceIn {
  id: string; itemId: string; score: number; descriptor: number[];
  /** Outfit colour shares, if measured. */
  outfit?: number[] | null;
  /** Which event the photo is from (capture day or folder). Outfits only compare within one event. */
  event?: string | null;
}
export interface Anchor { id: string; faces: FaceIn[] }

/** How far around the slider value the outfit gets a say. */
export const OUTFIT_BAND = 0.08;
/** Faces further apart than this are never joined, whatever they wear (strangers start around here). */
export const OUTFIT_CEILING = 0.6;
/** Outfit distances: below SAME is "same clothes", above DIFFERENT is "clearly different". */
export const OUTFIT_SAME = 0.22;
export const OUTFIT_DIFFERENT = 0.7;
/** A new face is checked against this many of a group's clearest faces (blurry ones vary too much to all agree). */
export const TUNE = { checkBest: 99 };

type Verdict = "yes" | "outfit" | "no";

/** How much better an outfit must match than anyone else's in the same photos to count. */
export const OUTFIT_MARGIN = 0.1;

/**
 * Builds the face-vs-face judge. An outfit only counts as "the same" when it
 * also tells that person apart from everyone else in both photos: three
 * people in black, bridesmaids or a team kit can't vouch for anyone.
 */
export function makeJudge(threshold: number, allFaces: FaceIn[]) {
  const strong = threshold - OUTFIT_BAND, borderline = Math.min(threshold + OUTFIT_BAND, OUTFIT_CEILING);
  const byItem = new Map<string, FaceIn[]>();
  for (const f of allFaces) byItem.set(f.itemId, [...(byItem.get(f.itemId) ?? []), f]);
  const distinctive = (f: FaceIn, g: FaceIn, od: number) => {
    const others = [
      ...(byItem.get(f.itemId) ?? []).filter((h) => h.id !== f.id).map((h) => [h, g] as const),
      ...(byItem.get(g.itemId) ?? []).filter((h) => h.id !== g.id).map((h) => [h, f] as const),
    ];
    return others.every(([h, x]) => !h.outfit || outfitDistance(h.outfit, x.outfit!) > od + OUTFIT_MARGIN);
  };
  /** Same clothes, same event, and nobody else in either photo dressed like that. */
  const vouch = (f: FaceIn, g: FaceIn): boolean => {
    if (!f.outfit || !g.outfit || !f.event || f.event !== g.event) return false;
    const od = outfitDistance(f.outfit, g.outfit);
    return od < OUTFIT_SAME && distinctive(f, g, od);
  };
  const judge = function judge(f: FaceIn, g: FaceIn): Verdict {
    const d = distance(f.descriptor, g.descriptor);
    if (d < strong) return "yes";
    if (d >= borderline) return "no";
    const comparable = f.outfit && g.outfit && f.event && f.event === g.event;
    const od = comparable ? outfitDistance(f.outfit!, g.outfit!) : null;
    if (d < threshold) return od !== null && od > OUTFIT_DIFFERENT ? "no" : "yes";
    return od !== null && od < OUTFIT_SAME && distinctive(f, g, od) ? "outfit" : "no";
  };
  return { judge, vouch };
}

export interface Grouping {
  /** face id → existing person id */
  toAnchor: Map<string, string>;
  /** new groups of face ids */
  clusters: string[][];
  /** faces that only joined because their outfit matched */
  viaOutfit: Set<string>;
}

/**
 * Assign faces to existing people (anchors) when they fit, then group the
 * rest. A person appears at most once per photo, and a new face has to fit
 * every face already in a group (lookalikes fit one member, rarely all).
 */
export function groupFaces(faces: FaceIn[], anchors: Anchor[], threshold: number): Grouping {
  const { judge, vouch } = makeJudge(threshold, [...faces, ...anchors.flatMap((a) => a.faces)]);
  const toAnchor = new Map<string, string>();
  const viaOutfit = new Set<string>();
  const borderline = Math.min(threshold + OUTFIT_BAND, OUTFIT_CEILING);

  // Known people: near their average, matched by at least one of their faces, and not ruled out by any face from the same event.
  const known = anchors.filter((a) => a.faces.length).map((a) => ({ id: a.id, c: mean(a.faces.map((f) => f.descriptor)), faces: [...a.faces], items: new Set(a.faces.map((f) => f.itemId)) }));
  const rest: FaceIn[] = [];
  for (const f of faces) {
    let best: (typeof known)[number] | null = null, bestD = borderline, bestByOutfit = false;
    for (const a of known) {
      if (a.items.has(f.itemId)) continue;
      const d = distance(f.descriptor, a.c);
      if (d >= bestD) continue;
      const verdicts = a.faces.map((g) => ({ v: judge(f, g), d: distance(f.descriptor, g.descriptor) }));
      const hit = verdicts.find((x) => x.v === "yes") ?? verdicts.find((x) => x.v === "outfit");
      // A close face turned down only because the clothes at the same event are clearly different.
      const vetoed = verdicts.some((x) => x.v === "no" && x.d < threshold);
      if (hit && !vetoed) { bestD = d; best = a; bestByOutfit = hit.v === "outfit"; }
    }
    if (best) {
      toAnchor.set(f.id, best.id); best.items.add(f.itemId); best.faces.push(f);
      if (bestByOutfit) viaOutfit.add(f.id);
    } else rest.push(f);
  }

  type C = { faces: FaceIn[]; sum: number[]; items: Set<string> };
  const cs: C[] = [];
  const centroid = (c: C) => c.sum.map((x) => x / c.faces.length);
  // A face fits a group when it's close to all of it. Members it's only borderline-close to
  // are allowed when its outfit clearly matches one of the group at the same event.
  const fit = (f: FaceIn, c: C): Verdict => {
    let needsOutfit = false, outfitMatch = false;
    for (const g of c.faces) {
      const d = distance(f.descriptor, g.descriptor);
      if (d >= borderline) return "no";
      const v = judge(f, g);
      if (v === "outfit") needsOutfit = true;
      if (v === "outfit" || vouch(f, g)) outfitMatch = true;
      else if (v === "no") {
        if (d < threshold) return "no"; // close face, clearly different clothes
        needsOutfit = true;
      }
    }
    if (!needsOutfit) return "yes";
    return outfitMatch ? "outfit" : "no";
  };
  // Clearest faces first so groups form around good examples.
  for (const f of [...rest].sort((a, b) => b.score - a.score)) {
    let best: C | null = null, bestD = borderline, bestV: Verdict = "no";
    for (const c of cs) {
      if (c.items.has(f.itemId)) continue;
      const d = distance(f.descriptor, centroid(c));
      if (d >= bestD) continue;
      const v = fit(f, c);
      if (v !== "no") { bestD = d; best = c; bestV = v; }
    }
    if (best) {
      best.faces.push(f); best.items.add(f.itemId); f.descriptor.forEach((v, i) => (best!.sum[i] += v));
      if (bestV === "outfit") viaOutfit.add(f.id);
    } else cs.push({ faces: [f], sum: [...f.descriptor], items: new Set([f.itemId]) });
  }
  // Join groups that turned out to be one person (every face fits the other group).
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      if ([...b.items].some((it) => a.items.has(it))) continue;
      if (distance(centroid(a), centroid(b)) >= borderline) continue;
      const vs = b.faces.map((f) => fit(f, a));
      if (vs.every((v) => v !== "no")) {
        b.faces.forEach((f, k) => { if (vs[k] === "outfit") viaOutfit.add(f.id); });
        a.faces.push(...b.faces); b.items.forEach((it) => a.items.add(it)); b.sum.forEach((v, k) => (a.sum[k] += v));
        cs.splice(j, 1); changed = true; break outer;
      }
    }
  }
  return { toAnchor, clusters: cs.map((c) => c.faces.map((f) => f.id)), viaOutfit };
}

/** Event key for a photo: its capture day, else its Drive folder. */
export function eventKey(takenAt: string | null | undefined, section: string): string {
  return takenAt && /^\d{4}[:-]\d{2}[:-]\d{2}/.test(takenAt) ? `day:${takenAt.slice(0, 10).replace(/-/g, ":")}` : `folder:${section}`;
}
