/**
 * Storage for thumbnails, previews and prepared ZIPs. STORAGE_DRIVER picks one:
 * - local: files in ./storage (default on your computer)
 * - db:    rows in the Postgres "blobs" table (default on Vercel when no bucket is set; free, no extra service)
 * - s3:    any S3-compatible bucket: Supabase, Cloudflare R2, Firebase/Google Cloud Storage (default when S3_BUCKET is set)
 */
import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, writeFile, stat, rm } from "node:fs/promises";
import path from "node:path";
import { env } from "./env";

type Driver = "local" | "db" | "s3";
export function storageDriver(): Driver {
  const explicit = process.env.STORAGE_DRIVER as Driver | undefined;
  if (explicit === "local" || explicit === "db" || explicit === "s3") return explicit;
  if (process.env.S3_BUCKET) return "s3";
  return process.env.VERCEL ? "db" : "local";
}
const useLocal = () => storageDriver() === "local";
const useDb = () => storageDriver() === "db";

/** Postgres storage, loaded lazily so the local/S3 paths don't need the DB module. */
async function dbStore() {
  const { db, schema } = await import("@/db");
  const { eq } = await import("drizzle-orm");
  return { db, schema, eq };
}
const localRoot = () => path.resolve(process.env.STORAGE_DIR ?? "./storage");

function localPath(key: string): string {
  if (process.env.VERCEL) throw new Error("Local folder storage doesn't work on Vercel. Remove STORAGE_DRIVER=local (database storage is used by default).");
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
    // Google Cloud Storage (Firebase Storage) rejects the newer default checksum headers; only send them when required.
    requestChecksumCalculation: "WHEN_REQUIRED",
    responseChecksumValidation: "WHEN_REQUIRED",
  });
  return s3;
}

export async function putObject(key: string, body: Buffer, contentType: string) {
  if (useDb()) {
    const { db, schema } = await dbStore();
    await db.insert(schema.blobs).values({ key, contentType, size: body.length, data: body })
      .onConflictDoUpdate({ target: schema.blobs.key, set: { contentType, size: body.length, data: body, createdAt: new Date() } });
    return;
  }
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
  if (useDb()) {
    // Only used for background ZIPs (worker mode). Keep it bounded: the database is not a file store.
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const c of body) {
      size += (c as Buffer).length;
      if (size > 200 * 1024 * 1024) throw new Error("ZIP too large for database storage; set up S3-compatible storage");
      chunks.push(c as Buffer);
    }
    return putObject(key, Buffer.concat(chunks), contentType);
  }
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
  if (useDb()) {
    const { db, schema, eq } = await dbStore();
    const row = await db.query.blobs.findFirst({ where: eq(schema.blobs.key, key) });
    if (!row) throw new Error(`Not found: ${key}`);
    return { body: new Response(new Uint8Array(row.data)).body!, length: row.size, contentType: row.contentType };
  }
  if (useLocal()) {
    const p = localPath(key);
    const s = await stat(p);
    return { body: Readable.toWeb(createReadStream(p)) as unknown as ReadableStream, length: s.size, contentType: MIME[path.extname(p)] };
  }
  const res = await client().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  return { body: res.Body!.transformToWebStream(), length: res.ContentLength, contentType: res.ContentType };
}

export async function deleteObject(key: string) {
  if (useDb()) {
    const { db, schema, eq } = await dbStore();
    await db.delete(schema.blobs).where(eq(schema.blobs.key, key));
    return;
  }
  if (useLocal()) { await rm(localPath(key), { force: true }); return; }
  await client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
}
