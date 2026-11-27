import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { getGalleryContext } from "@/lib/access";
import { loadGalleryItems } from "@/lib/gallery-data";
import { syncIfStale } from "@/lib/sync";
import { submitIdentity, submitPassword } from "./actions";
import { IdentityForm, PasswordForm } from "./GateForms";
import { GalleryClient } from "./GalleryClient";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";

export const dynamic = "force-dynamic";

export default async function GalleryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await getGalleryContext(slug);
  const g = ctx.gallery;
  if (ctx.state === "not_found" || !g) notFound();

  if (ctx.state === "expired") {
    return (<main><h1>{g.name}</h1><p>This gallery has expired. Please contact the photographer if you still need access.</p></main>);
  }
  if (ctx.state === "needs_password") {
    return (<main><h1>{g.name}</h1><PasswordForm action={submitPassword.bind(null, slug)} /></main>);
  }
  if (ctx.state === "needs_identity") {
    return (<main><h1>{g.name}</h1><IdentityForm action={submitIdentity.bind(null, slug)} /></main>);
  }

  await syncIfStale(g);
  if (ctx.visitor && Date.now() - ctx.visitor.lastSeenAt.getTime() > 3600_000) {
    await db.update(schema.visitors).set({ lastSeenAt: new Date() }).where(eq(schema.visitors.id, ctx.visitor.id));
  }
  const items = await loadGalleryItems(g.id, ctx.visitor?.id ?? null);
  const formats = (ctx.admin ? [...FORMATS] : FORMATS.filter((f) => g.allowedFormats.includes(f))).map((f) => ({ value: f, label: FORMAT_LABELS[f] }));

  return (
    <main>
      <h1>{g.name}</h1>
      <p>
        {ctx.visitor ? <>Signed in as {ctx.visitor.name} ({ctx.visitor.email})</> : <>Viewing as the photographer (admin preview)</>}
        {g.expiresAt && <> · Available until {g.expiresAt.toLocaleDateString()}</>}
      </p>
      {items.length === 0 && <p>No photos yet{g.lastSyncedAt ? "" : " (the gallery is being prepared, refresh in a minute)"}.</p>}
      <GalleryClient
        slug={slug}
        items={items}
        canStar={!!ctx.visitor && g.starsEnabled}
        showStars={g.starsEnabled}
        showComments={g.commentsEnabled}
        downloadsEnabled={g.downloadsEnabled || ctx.admin}
        formats={formats}
      />
    </main>
  );
}
