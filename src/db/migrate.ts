import { migrate } from "drizzle-orm/node-postgres/migrator";
import { db, pool } from "./index";

const url = process.env.DATABASE_URL ?? "";
if (!url || (process.env.VERCEL && /localhost|127\.0\.0\.1/.test(url))) {
  console.error("\nDATABASE_URL is not set for this deployment.\nAdd your Neon connection string in Vercel → Settings → Environment Variables (see DEPLOY.md), then redeploy.\n");
  process.exit(1);
}

migrate(db, { migrationsFolder: "./drizzle" })
  .then(() => { console.log("migrations applied"); return pool.end(); })
  .catch((e) => { console.error(e); process.exit(1); });
