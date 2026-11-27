import { and, eq, gt, lt, count } from "drizzle-orm";
import { db, schema } from "@/db";
import { config } from "./env";
import { isLimited } from "./ratelimit-rules";


export async function passwordAttemptAllowed(ip: string, collectionId: string): Promise<boolean> {
  const since = new Date(Date.now() - config.loginWindowMs);
  const [row] = await db.select({ n: count() }).from(schema.loginAttempts).where(and(
    eq(schema.loginAttempts.ip, ip), eq(schema.loginAttempts.collectionId, collectionId), gt(schema.loginAttempts.createdAt, since),
  ));
  return !isLimited(row.n);
}

export async function recordFailedAttempt(ip: string, collectionId: string) {
  await db.insert(schema.loginAttempts).values({ ip, collectionId });
  // opportunistic cleanup
  await db.delete(schema.loginAttempts).where(lt(schema.loginAttempts.createdAt, new Date(Date.now() - 24 * 3600_000)));
}
