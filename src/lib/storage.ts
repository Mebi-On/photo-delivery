/**
 * Storage for thumbnails, previews and prepared ZIPs.
 * - Local development: files in ./storage (STORAGE_DRIVER=local, the default when S3_BUCKET is unset).
 * - Production: any S3-compatible bucket (Cloudflare R2).
 */
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, writeFile, stat, rm } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

const useLocal = () => (process.env.STORAGE_DRIVER ?? (process.env.S3_BUCKET ? "s3" : "local")) === "local";
const localRoot = () => path.resolve(process.env.STORAGE_DIR ?? "./storage");

function localPath(key: string): string {
  if (process.env.VERCEL) throw new Error("Storage isn't set up: add the S3_* variables (Cloudflare R2) in Vercel. See DEPLOY.md.");
  const p = path.resolve(localRoot(), key);
  if (!p.startsWith(localRoot() + path.sep)) throw new Error("Invalid storage key");
  return p;
}

const MIME: Record<string, string> = { ".webp": "image/webp", ".zip": "application/zip", ".jpg": "image/jpeg" };

let s3: S3Client | null = null;
function client() {
  s3 ??= new S3Client({
    endpoint: env.S3_ENDPOINT,
    region: env.S3_REGION,
    forcePathStyle: env.S3_FORCE_PATH_STYLE,
    credentials: { accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY },
  });
  return s3;
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  if (useLocal()) {
    const p = localPath(key);
    await mkdir(path.dirname(p), { recursive: true });
    await writeFile(p, body);
    return;
  }
  await client().send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
}

/** Upload from a stream of unknown length (used for big ZIPs). */
export async function putStream(key: string, body: Readable, contentType: string) {
  if (useLocal()) {
    const p = localPath(key);
    await mkdir(path.dirname(p), { recursive: true });
    await pipeline(body, createWriteStream(p));
    return;
  }
  await new Upload({
    client: client(),
    params: { Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType },
    partSize: 16 * 1024 * 1024,
    queueSize: 2,
  }).done();
}

export async function getObject(key: string): Promise<{ body: ReadableStream; length?: number; contentType?: string }> {
  if (useLocal()) {
    const p = localPath(key);
    const s = await stat(p);
    return { body: Readable.toWeb(createReadStream(p)) as unknown as ReadableStream, length: s.size, contentType: MIME[path.extname(p)] };
  }
  const res = await client().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  return { body: res.Body!.transformToWebStream(), length: res.ContentLength, contentType: res.ContentType };
}

export async function deleteObject(key: string) {
  if (useLocal()) { await rm(localPath(key), { force: true }); return; }
  await client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
}
