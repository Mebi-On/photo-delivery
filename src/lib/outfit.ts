/**
 * Outfit colour shares: what share of the area under a face each of 24 colour
 * buckets takes (e.g. 60% navy, 25% white). Brightness is only split coarsely,
 * so the same clothes under flash and in shade still look alike. Pure code,
 * used in the browser (measuring) and on the server (comparing).
 */

export const OUTFIT_BUCKETS = 24; // 4 neutrals (black, dark grey, light grey, white) + 10 hues × 2 (dark, light)
const HUES = 10;

export const BOX = { half: 0.7, tall: 2.2 };

export interface Box { x: number; y: number; w: number; h: number }

/** Where to measure, in pixels: a box under the face about 2 faces wide, 2½ tall, minus its outer edges. */
export function chestBox(face: Box, imgW: number, imgH: number): Box | null {
  const cx = face.x + face.w / 2;
  const top = face.y + face.h * 1.15;
  const want = { x: cx - face.w * BOX.half, y: top, w: face.w * BOX.half * 2, h: face.h * BOX.tall }; // 2 faces wide, minus the outer edges
  const x0 = Math.max(0, want.x), y0 = Math.max(0, want.y);
  const x1 = Math.min(imgW, want.x + want.w), y1 = Math.min(imgH, want.y + want.h);
  if (x1 <= x0 || y1 <= y0) return null;
  // Mostly out of the frame (face near the bottom edge): too little to go on.
  if ((x1 - x0) * (y1 - y0) < want.w * want.h * 0.3) return null;
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Skin test in YCbCr, which works across skin tones. */
function isSkin(r: number, g: number, b: number): boolean {
  const cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b;
  const cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b;
  return cb >= 77 && cb <= 127 && cr >= 137 && cr <= 173;
}

export function bucketOf(r: number, g: number, b: number): number {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const v = max / 255, s = max === 0 ? 0 : (max - min) / max;
  if (s < 0.22 || v < 0.12) return v < 0.22 ? 0 : v < 0.5 ? 1 : v < 0.8 ? 2 : 3;
  let h: number;
  const d = max - min;
  if (max === r) h = ((g - b) / d + 6) % 6; else if (max === g) h = (b - r) / d + 2; else h = (r - g) / d + 4;
  const hue = Math.min(HUES - 1, Math.floor((h / 6) * HUES));
  return 4 + hue * 2 + (v < 0.5 ? 0 : 1);
}

/**
 * Per-photo colour balance (grey-world): undoes warm/cool casts from flash,
 * tungsten or shade so the same clothes read the same across shots.
 */
export function imageBalance(rgba: Uint8ClampedArray): [number, number, number] {
  let r = 0, g = 0, b = 0, n = 0;
  const step = Math.max(4, Math.floor(rgba.length / 4 / 20000)) * 4;
  for (let i = 0; i < rgba.length; i += step) { r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; n++; }
  const grey = (r + g + b) / 3 / n || 1;
  return [grey / (r / n || 1), grey / (g / n || 1), grey / (b / n || 1)];
}

const ramp = (x: number, lo: number, hi: number) => Math.max(0, Math.min(1, (x - lo) / (hi - lo)));

/**
 * Adds one pixel spread over neighbouring buckets instead of all-or-nothing,
 * so a colour sitting on a boundary (navy vs black, red vs orange) doesn't flip
 * between shots.
 */
export function addSoft(counts: number[], r: number, g: number, b: number): void {
  const max = Math.max(r, g, b), min = Math.min(r, g, b);
  const v = max / 255, s = max === 0 ? 0 : (max - min) / max;
  const colourful = ramp(s, 0.15, 0.32) * ramp(v, 0.08, 0.18);
  if (colourful < 1) {
    // neutrals: black, dark grey, light grey, white, blended along brightness
    const pos = Math.max(0, Math.min(3, v * 4 - 0.5));
    const lo = Math.floor(pos), hi = Math.min(3, lo + 1), t = pos - lo;
    counts[lo] += (1 - colourful) * (1 - t);
    counts[hi] += (1 - colourful) * t;
  }
  if (colourful > 0) {
    const d = max - min;
    let h = max === r ? ((g - b) / d + 6) % 6 : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
    const pos = (h / 6) * HUES - 0.5; // bucket centres
    const lo = ((Math.floor(pos) % HUES) + HUES) % HUES, hi = (lo + 1) % HUES, t = pos - Math.floor(pos);
    const light = ramp(v, 0.35, 0.65);
    for (const [hue, wh] of [[lo, 1 - t], [hi, t]] as const) {
      counts[4 + hue * 2] += colourful * wh * (1 - light);
      counts[4 + hue * 2 + 1] += colourful * wh * light;
    }
  }
}

/** Colour shares of the RGBA pixels inside `box`; null when there's too little clothing to read. */
export function outfitShares(rgba: Uint8ClampedArray, imgW: number, box: Box, balance: [number, number, number] = [1, 1, 1]): number[] | null {
  const counts = new Array(OUTFIT_BUCKETS).fill(0);
  let n = 0;
  const step = Math.max(1, Math.floor(Math.sqrt((box.w * box.h) / 4000))); // ~4000 samples is plenty
  for (let y = Math.floor(box.y); y < box.y + box.h; y += step) {
    for (let x = Math.floor(box.x); x < box.x + box.w; x += step) {
      const i = (y * imgW + x) * 4;
      const r = Math.min(255, rgba[i] * balance[0]), g = Math.min(255, rgba[i + 1] * balance[1]), b = Math.min(255, rgba[i + 2] * balance[2]);
      if (isSkin(r, g, b)) continue;
      addSoft(counts, r, g, b);
      n++;
    }
  }
  if (n < 60) return null;
  return counts.map((c) => Math.round((c / n) * 1e4) / 1e4);
}

/** Lets a colour count a little towards its neighbouring hues, so slight lighting shifts don't matter. */
function soften(a: number[]): number[] {
  const out = a.slice(0, 4).concat(new Array(HUES * 2).fill(0));
  for (let hue = 0; hue < HUES; hue++) for (let lv = 0; lv < 2; lv++) {
    const v = a[4 + hue * 2 + lv];
    const prev = (hue + HUES - 1) % HUES, next = (hue + 1) % HUES;
    out[4 + hue * 2 + lv] += v * 0.6;
    out[4 + prev * 2 + lv] += v * 0.2;
    out[4 + next * 2 + lv] += v * 0.2;
  }
  return out;
}

/** 0 = identical colour mix, 1 = nothing in common. */
export function outfitDistance(a: number[], b: number[]): number {
  const A = soften(a), B = soften(b);
  let s = 0;
  for (let i = 0; i < A.length; i++) s += Math.abs(A[i] - B[i]);
  return s / 2;
}
