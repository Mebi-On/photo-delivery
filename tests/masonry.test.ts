import { describe, it, expect } from "vitest";
import { toColumns } from "@/lib/masonry";

type P = { id: number; r: number };
const heightOf = (col: P[]) => col.reduce((s, p) => s + 1 / p.r, 0);
const spread = (cols: P[][]) => { const hs = cols.map(heightOf); return Math.max(...hs) - Math.min(...hs); };

/** The previous behaviour, for comparison. */
function greedy(items: P[], cols: number): P[][] {
  const out: P[][] = Array.from({ length: cols }, () => []);
  const hs = new Array(cols).fill(0);
  for (const it of items) { let c = 0; for (let i = 1; i < cols; i++) if (hs[i] < hs[c]) c = i; out[c].push(it); hs[c] += 1 / it.r; }
  return out;
}

function rand(seed: number) { return () => ((seed = (seed * 16807) % 2147483647) / 2147483647); }

describe("toColumns", () => {
  it("keeps every photo exactly once", () => {
    const items = Array.from({ length: 37 }, (_, i) => ({ id: i, r: i % 3 ? 1.5 : 0.67 }));
    const cols = toColumns(items, 4, (p) => p.r);
    expect(cols.flat().map((p) => p.id).sort((a, b) => a - b)).toEqual(items.map((p) => p.id));
  });

  it("leaves everything above the last two rows in the original placement", () => {
    const items = Array.from({ length: 30 }, (_, i) => ({ id: i, r: [1.5, 0.67, 1, 1.33][i % 4] }));
    const a = toColumns(items, 4, (p) => p.r), b = greedy(items.slice(0, 22), 4);
    b.forEach((col, c) => expect(a[c].slice(0, col.length).map((p) => p.id)).toEqual(col.map((p) => p.id)));
  });

  it("keeps gallery order within each column", () => {
    const items = Array.from({ length: 25 }, (_, i) => ({ id: i, r: [1.5, 0.67, 1][i % 3] }));
    for (const col of toColumns(items, 4, (p) => p.r)) {
      const ids = col.map((p) => p.id);
      expect(ids).toEqual([...ids].sort((x, y) => x - y));
    }
  });

  it("finishes much more level than plain shortest-column placement", () => {
    let better = 0, total = 0, worseCount = 0;
    for (let s = 1; s <= 200; s++) {
      const r = rand(s);
      const items = Array.from({ length: 10 + Math.floor(r() * 150) }, (_, i) => ({ id: i, r: r() < 0.4 ? 0.67 : r() < 0.8 ? 1.5 : 1 }));
      const cols = 2 + Math.floor(r() * 4);
      const now = spread(toColumns(items, cols, (p) => p.r)), before = spread(greedy(items, cols));
      total++; if (now < before - 1e-6) better++; if (now > before + 1e-6) worseCount++;
    }
    expect(worseCount).toBe(0);
    expect(better / total).toBeGreaterThan(0.6);
  });
});
