/** Spread items over columns, each going to the currently shortest column (keeps reading order roughly left-to-right). */
export function toColumns<T>(items: T[], cols: number, ratio: (t: T) => number): T[][] {
  const out: T[][] = Array.from({ length: cols }, () => []);
  const heights = new Array(cols).fill(0);
  for (const it of items) {
    let c = 0;
    for (let i = 1; i < cols; i++) if (heights[i] < heights[c] - 0.01) c = i;
    out[c].push(it);
    heights[c] += 1 / ratio(it);
  }
  return out;
}

export const COLUMN_WIDTH = 280;
