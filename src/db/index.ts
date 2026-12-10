import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import * as schema from "./schema";

// The pool only connects on first query, so importing this during `next build` is safe.
const g = globalThis as unknown as { __pool?: Pool };
export const pool = g.__pool ?? new Pool({ connectionString: process.env.DATABASE_URL, max: process.env.VERCEL ? 3 : 10 });
if (process.env.NODE_ENV !== "production") g.__pool = pool;

export const db = drizzle(pool, { schema });
export { schema };
