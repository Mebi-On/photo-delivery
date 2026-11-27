import { S3Client, PutObjectCommand, GetObjectCommand, DeleteObjectCommand } from "@aws-sdk/client-s3";
import { Upload } from "@aws-sdk/lib-storage";
import type { Readable } from "node:stream";
import { env } from "./env";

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
  await client().send(new PutObjectCommand({ Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType }));
}

/** Multipart upload from a stream of unknown length (used for big ZIPs). */
export async function putStream(key: string, body: Readable, contentType: string) {
  await new Upload({
    client: client(),
    params: { Bucket: env.S3_BUCKET, Key: key, Body: body, ContentType: contentType },
    partSize: 16 * 1024 * 1024,
    queueSize: 2,
  }).done();
}

export async function getObject(key: string): Promise<{ body: ReadableStream; length?: number; contentType?: string }> {
  const res = await client().send(new GetObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
  return { body: res.Body!.transformToWebStream(), length: res.ContentLength, contentType: res.ContentType };
}

export async function deleteObject(key: string) {
  await client().send(new DeleteObjectCommand({ Bucket: env.S3_BUCKET, Key: key }));
}
