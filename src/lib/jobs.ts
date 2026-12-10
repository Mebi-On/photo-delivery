/**
 * Background jobs (pg-boss). Only used when a separate worker process runs
 * (WORKER_ENABLED=true, e.g. on Railway or with docker compose). On serverless
 * hosting such as Vercel the app does the same work during requests instead.
 */
import type PgBoss from "pg-boss";
import { env } from "./env";

export const Q = {
  sync: "sync-collection",
  portfolio: "sync-portfolio",
  thumbs: "make-thumbs",
  zip: "build-zip",
  cleanup: "cleanup",
} as const;

export function workerEnabled(): boolean {
  return process.env.WORKER_ENABLED === "true";
}

const g = globalThis as unknown as { __boss?: Promise<PgBoss> };

export function boss(): Promise<PgBoss> {
  g.__boss ??= (async () => {
    const { default: PgBossCtor } = await import("pg-boss");
    const b = new PgBossCtor({ connectionString: env.DATABASE_URL });
    b.on("error", (e) => console.error("[pg-boss]", e));
    await b.start();
    for (const name of Object.values(Q)) {
      if (!(await b.getQueue(name))) await b.createQueue(name);
    }
    return b;
  })();
  return g.__boss;
}

export async function enqueueSync(collectionId: string) {
  // At most one queued sync per collection per minute.
  await (await boss()).send(Q.sync, { collectionId }, { singletonKey: collectionId, singletonSeconds: 60, retryLimit: 2 });
}

export async function enqueuePortfolioSync() {
  await (await boss()).send(Q.portfolio, {}, { singletonKey: "portfolio", singletonSeconds: 30 });
}

export async function enqueueThumbs(itemIds: string[]) {
  if (!itemIds.length) return;
  await (await boss()).insert(itemIds.map((itemId) => ({ name: Q.thumbs, data: { itemId }, retryLimit: 2 })));
}

export async function enqueueZip(jobId: string) {
  await (await boss()).send(Q.zip, { jobId }, { retryLimit: 1, expireInSeconds: 6 * 3600 });
}
