/** Pure face grouping (no database), shared by the server and tests. */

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


export interface FaceIn { id: string; itemId: string; score: number; descriptor: number[] }
export interface Anchor { id: string; descriptors: number[][]; itemIds: Set<string> }

/**
 * Assign faces to existing people (anchors) when close enough, then group the
 * rest. A person appears at most once per photo, so a cluster that already has
 * a face from the same photo is never a match.
 */
export function groupFaces(faces: FaceIn[], anchors: Anchor[], threshold: number): { toAnchor: Map<string, string>; clusters: string[][] } {
  const toAnchor = new Map<string, string>();
  const centroids = anchors.map((a) => ({ id: a.id, c: mean(a.descriptors), ds: a.descriptors, items: new Set(a.itemIds) }));
  const rest: FaceIn[] = [];
  for (const f of faces) {
    let best: (typeof centroids)[number] | null = null, bestD = threshold;
    for (const a of centroids) {
      if (a.items.has(f.itemId)) continue;
      const d = distance(f.descriptor, a.c);
      // Known people: near their average, and near at least one photo already confirmed as them.
      if (d < bestD && a.ds.some((x) => distance(f.descriptor, x) < threshold * 0.9)) { bestD = d; best = a; }
    }
    if (best) { toAnchor.set(f.id, best.id); best.items.add(f.itemId); } else rest.push(f);
  }

  type C = { faces: FaceIn[]; sum: number[]; items: Set<string> };
  const cs: C[] = [];
  const centroid = (c: C) => c.sum.map((x) => x / c.faces.length);
  // A new face must be close to the group's average AND to every face already in it.
  // (Checked on real photos: lookalikes can be close to one member but not to all.)
  const fitsAll = (f: FaceIn, c: C) => c.faces.every((g) => distance(f.descriptor, g.descriptor) < threshold);
  const nearest = (f: FaceIn) => {
    let best: C | null = null, bestD = threshold;
    for (const c of cs) {
      if (c.items.has(f.itemId)) continue;
      const d = distance(f.descriptor, centroid(c));
      if (d < bestD && fitsAll(f, c)) { bestD = d; best = c; }
    }
    return best;
  };
  // Clearest faces first so clusters form around good examples.
  for (const f of [...rest].sort((a, b) => b.score - a.score)) {
    const c = nearest(f);
    if (c) { c.faces.push(f); c.items.add(f.itemId); f.descriptor.forEach((v, i) => (c.sum[i] += v)); }
    else cs.push({ faces: [f], sum: [...f.descriptor], items: new Set([f.itemId]) });
  }
  // Merge clusters whose centres ended up close (and never share a photo).
  for (let changed = true; changed;) {
    changed = false;
    outer: for (let i = 0; i < cs.length; i++) for (let j = i + 1; j < cs.length; j++) {
      const a = cs[i], b = cs[j];
      if ([...b.items].some((it) => a.items.has(it))) continue;
      if (distance(centroid(a), centroid(b)) < threshold * 0.9 && b.faces.every((f) => fitsAll(f, a))) {
        a.faces.push(...b.faces); b.items.forEach((it) => a.items.add(it)); b.sum.forEach((v, k) => (a.sum[k] += v));
        cs.splice(j, 1); changed = true; break outer;
      }
    }
  }
  return { toAnchor, clusters: cs.map((c) => c.faces.map((f) => f.id)) };
}

