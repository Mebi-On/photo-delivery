/**
 * Column ("masonry") layout. Photos keep gallery order, each going to the
 * currently shortest column. The last couple of rows are then arranged so the
 * columns finish as level as possible (no cropping).
 */

export const COLUMN_WIDTH = 280;

function shortest(heights: number[]): number {
  let c = 0;
  for (let i = 1; i < heights.length; i++) if (heights[i] < heights[c] - 1e-9) c = i;
  return c;
}

export function toColumns<T>(items: T[], cols: number, ratio: (t: T) => number): T[][] {
  const h = (t: T) => 1 / Math.max(0.05, ratio(t)); // height relative to column width
  const out: T[][] = Array.from({ length: cols }, () => []);
  const heights = new Array(cols).fill(0);
  if (cols <= 1) return [items.slice()];

  // 1. Everything except the tail: plain shortest-column placement (keeps reading order).
  const tailSize = Math.min(items.length, cols * 2);
  const headEnd = items.length - tailSize;
  for (let i = 0; i < headEnd; i++) {
    const c = shortest(heights);
    out[c].push(items[i]);
    heights[c] += h(items[i]);
  }

  // 2. Tail: try two starting arrangements, improve each, keep the most level.
  const tail = items.slice(headEnd).map((item, k) => ({ item, k, height: h(item) }));
  const spread = (hs: number[]) => Math.max(...hs) - Math.min(...hs);

  const place = (order: typeof tail) => {
    const assign = new Array<number>(tail.length);
    const hs = heights.slice();
    for (const t of order) { const c = shortest(hs); assign[t.k] = c; hs[c] += t.height; }
    return { assign, hs };
  };

  /** Move or swap single photos between columns while that narrows the gap. */
  const improve = ({ assign, hs }: { assign: number[]; hs: number[] }) => {
    let improved = true;
    for (let pass = 0; improved && pass < 20; pass++) {
      improved = false;
      for (let a = 0; a < tail.length; a++) {
        for (let c = 0; c < cols; c++) {
          const from = assign[a];
          if (c === from) continue;
          const before = spread(hs);
          hs[from] -= tail[a].height; hs[c] += tail[a].height;
          if (spread(hs) < before - 1e-6) { assign[a] = c; improved = true; continue; }
          hs[from] += tail[a].height; hs[c] -= tail[a].height;
        }
        for (let b = a + 1; b < tail.length; b++) {
          const ca = assign[a], cb = assign[b];
          if (ca === cb) continue;
          const before = spread(hs);
          const d = tail[b].height - tail[a].height;
          hs[ca] += d; hs[cb] -= d;
          if (spread(hs) < before - 1e-6) { assign[a] = cb; assign[b] = ca; improved = true; continue; }
          hs[ca] -= d; hs[cb] += d;
        }
      }
    }
    return { assign, hs };
  };

  const inOrder = improve(place(tail));                                                  // the usual placement
  const tallestFirst = improve(place([...tail].sort((x, y) => y.height - x.height)));    // tallest photos first
  const { assign } = spread(tallestFirst.hs) < spread(inOrder.hs) - 1e-6 ? tallestFirst : inOrder;

  // Within each column the tail keeps gallery order.
  tail.forEach((t) => out[assign[t.k]].push(t.item));
  return out;
}
