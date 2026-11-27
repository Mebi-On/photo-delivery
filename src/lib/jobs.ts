import PgBoss from "pg-boss";
import { env } from "./env";

export const Q = {
  sync: "sync-collection",
  portfolio: "sync-portfolio",
  thumbs: "make-thumbs",
  zip: "build-zip",
  cleanup: "cleanup",
} as const;

const g = globalThis as unknown as { __boss?: Promise<PgBoss> };

export function boss(): Promise<PgBoss> {
  g.__boss ??= (async () => {
    const b = new PgBoss({ connectionString: env.DATABASE_URL });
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
