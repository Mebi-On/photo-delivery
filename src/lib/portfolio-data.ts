import { and, asc, eq } from "drizzle-orm";
import { db, schema } from "@/db";

export async function listAlbums() {
  return db.select().from(schema.collections).where(eq(schema.collections.type, "ALBUM")).orderBy(asc(schema.collections.sortOrder), asc(schema.collections.name));
}

export async function getAlbum(slug: string) {
  return db.query.collections.findFirst({ where: and(eq(schema.collections.slug, slug), eq(schema.collections.type, "ALBUM")) });
}
