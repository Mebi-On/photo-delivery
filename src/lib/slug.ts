import { eq } from "drizzle-orm";
import { db, schema } from "@/db";

export function slugify(s: string): string {
  return s.normalize("NFKD").replace(/[^\w\s-]/g, "").trim().replace(/[\s_]+/g, "-").replace(/-+/g, "-").toLowerCase().slice(0, 60) || "gallery";
}

export async function uniqueSlug(base: string): Promise<string> {
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base}-${n}`;
    const taken = await db.query.collections.findFirst({ where: eq(schema.collections.slug, candidate), columns: { id: true } });
    if (!taken) return candidate;
  }
}
