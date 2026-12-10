import Link from "next/link";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { adminVisitor, getGalleryContext } from "@/lib/access";
import { loadGalleryItems } from "@/lib/gallery-data";
import { syncIfStale } from "@/lib/sync";
import { submitIdentity, submitPassword } from "./actions";
import { IdentityForm, PasswordForm } from "./GateForms";
import { GalleryClient } from "./GalleryClient";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import { workerEnabled } from "@/lib/jobs";
import { convertLimit } from "@/lib/env";

export const dynamic = "force-dynamic";

export default async function GalleryPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const ctx = await getGalleryContext(slug);
  const g = ctx.gallery;
  if (ctx.state === "not_found" || !g) notFound();

  if (ctx.state === "expired") {
    return (<main><div className="card-box"><h1>{g.name}</h1><p>This gallery has expired. Please contact the photographer if you still need access.</p></div></main>);
  }
  if (ctx.state === "needs_password") {
    return (<main><div className="card-box"><h1>{g.name}</h1><PasswordForm action={submitPassword.bind(null, slug)} /></div></main>);
  }
  if (ctx.state === "needs_identity") {
    return (<main><div className="card-box"><h1>{g.name}</h1><IdentityForm action={submitIdentity.bind(null, slug)} /></div></main>);
  }

  await syncIfStale(g);
  if (ctx.visitor && Date.now() - ctx.visitor.lastSeenAt.getTime() > 3600_000) {
    await db.update(schema.visitors).set({ lastSeenAt: new Date() }).where(eq(schema.visitors.id, ctx.visitor.id));
  }
  const starrer = ctx.visitor ?? (ctx.admin ? await adminVisitor(g.id, false) : null);
  const items = await loadGalleryItems(g.id, starrer?.id ?? null);
  const formats = (ctx.admin ? [...FORMATS] : FORMATS.filter((f) => g.allowedFormats.includes(f))).map((f) => ({ value: f, label: FORMAT_LABELS[f] }));

  return (
    <main>
      {ctx.admin && !ctx.visitor && (
        <p className="banner">Admin preview: this is what clients see. Your stars are saved as &quot;Photographer&quot;. <Link href={`/admin/galleries/${g.id}`}>Back to managing this gallery</Link></p>
      )}
      <h1>{g.name}</h1>
      <p className="muted">
        {ctx.visitor && <>Signed in as {ctx.visitor.name} · </>}
        {items.length} {items.length === 1 ? "item" : "items"}
        {g.expiresAt && <> · Available until {g.expiresAt.toLocaleDateString()}</>}
      </p>
      {items.length === 0 && <p>No photos yet{g.lastSyncedAt ? "" : " (the gallery is being prepared, refresh in a minute)"}.</p>}
      <GalleryClient
        slug={slug}
        items={items}
        canStar={(!!ctx.visitor || ctx.admin) && g.starsEnabled}
        showStars={g.starsEnabled}
        showComments={g.commentsEnabled}
        downloadsEnabled={g.downloadsEnabled || ctx.admin}
        formats={formats}
        convertLimit={workerEnabled() ? null : convertLimit()}
      />
    </main>
  );
}
