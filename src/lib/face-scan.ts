/**
 * Face detection in the admin's browser. The model and its code are served by
 * this site from /face (copied there on install). Only fingerprints and face
 * positions leave the browser; no photos are uploaded anywhere.
 */
import type * as FaceApi from "@vladmandic/face-api";
import { chestBox, outfitShares } from "./outfit";

export interface ScannedFace { x: number; y: number; w: number; h: number; score: number; descriptor: number[]; outfit: number[] | null }

type Api = typeof FaceApi;
let loading: Promise<Api> | null = null;

/** Faces smaller than this (pixels across, in the preview) give unreliable fingerprints. */
const MIN_FACE_PX = 36;

export function loadFaceModel(): Promise<Api> {
  loading ??= (async () => {
    const api: Api = await import(/* webpackIgnore: true */ "/face/face-api.esm.js" as string);
    // Types don't list tf's backend helpers, but the bundled build has them.
    const tf = api.tf as unknown as { setBackend(b: string): Promise<boolean>; ready(): Promise<void> };
    if (!(await tf.setBackend("webgl").catch(() => false))) await tf.setBackend("cpu");
    await tf.ready();
    await Promise.all([
      api.nets.ssdMobilenetv1.loadFromUri("/face/models"),
      api.nets.faceLandmark68Net.loadFromUri("/face/models"),
      api.nets.faceRecognitionNet.loadFromUri("/face/models"),
    ]);
    return api;
  })();
  loading.catch(() => { loading = null; });
  return loading;
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Couldn't load the photo"));
    img.src = url;
  });
}

function readPixels(img: HTMLImageElement): Uint8ClampedArray | null {
  try {
    const c = document.createElement("canvas");
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    return ctx.getImageData(0, 0, c.width, c.height).data;
  } catch {
    return null; // outfit is optional; faces still work
  }
}

const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

/** Find faces in one photo (its preview image). */
export async function scanPhoto(api: Api, url: string): Promise<ScannedFace[]> {
  const img = await loadImage(url);
  const W = img.naturalWidth, H = img.naturalHeight;
  const found = await api
    .detectAllFaces(img, new api.SsdMobilenetv1Options({ minConfidence: 0.5, maxResults: 60 }))
    .withFaceLandmarks()
    .withFaceDescriptors();
  const kept = found.filter((f) => f.detection.box.width >= MIN_FACE_PX && f.detection.box.height >= MIN_FACE_PX);
  const pixels = kept.length ? readPixels(img) : null;
  return kept.map((f) => {
    const b = f.detection.box;
    const chest = pixels && chestBox({ x: b.x, y: b.y, w: b.width, h: b.height }, W, H);
    return {
      x: r4(b.x / W), y: r4(b.y / H), w: r4(b.width / W), h: r4(b.height / H),
      score: r4(f.detection.score),
      descriptor: Array.from(f.descriptor, (v) => Math.round(v * 1e5) / 1e5),
      outfit: chest && pixels ? outfitShares(pixels, W, chest) : null,
    };
  });
}

/** CSS to show just one face from a photo, with a little room around it. */
export function faceCropStyle(url: string, f: { x: number; y: number; w: number; h: number }): React.CSSProperties {
  const pad = 0.25;
  const w = Math.min(1, f.w * (1 + 2 * pad)), h = Math.min(1, f.h * (1 + 2 * pad));
  const x = Math.max(0, Math.min(1 - w, f.x - f.w * pad)), y = Math.max(0, Math.min(1 - h, f.y - f.h * pad));
  return {
    backgroundImage: `url(${url})`,
    backgroundSize: `${100 / w}% ${100 / h}%`,
    backgroundPosition: `${w >= 1 ? 0 : (x / (1 - w)) * 100}% ${h >= 1 ? 0 : (y / (1 - h)) * 100}%`,
  };
}
