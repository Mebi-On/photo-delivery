import Link from "next/link";
import { GalleryTheme } from "@/components/GalleryTheme";
import { ThemeToggle } from "@/components/ThemeToggle";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { adminVisitor, getGalleryContext, inScope } from "@/lib/access";
import { loadGalleryItems } from "@/lib/gallery-data";
import { syncIfStale } from "@/lib/sync";
import { submitPassword } from "./actions";
import { PasswordForm } from "./GateForms";
import { GalleryClient } from "./GalleryClient";
import { FORMAT_LABELS, FORMATS } from "@/lib/download-plan";
import { workerEnabled } from "@/lib/jobs";
import { convertLimit } from "@/lib/env";
import { listFolders } from "@/lib/folders";

export const dynamic = "force-dynamic";

export default async function GalleryPage({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ f?: string }> }) {
  const { slug } = await params;
  const { f } = await searchParams;
  const ctx = await getGalleryContext(slug);
  const g = ctx.gallery;
  if (ctx.state === "not_found" || !g) notFound();

  if (ctx.state === "expired") {
    return (<main><GalleryTheme theme={g.theme} /><div className="card-box"><h1>{g.name}</h1><p>This gallery has expired. Please contact the photographer if you still need access.</p></div></main>);
  }
  if (ctx.state === "needs_password") {
    return (<main><GalleryTheme theme={g.theme} /><div className="card-box"><h1>{g.name}</h1><PasswordForm action={submitPassword.bind(null, slug)} what={ctx.scope ? "These photos are" : "This gallery is"} /></div></main>);
  }


  await syncIfStale(g);
  if (ctx.visitor && Date.now() - ctx.visitor.lastSeenAt.getTime() > 3600_000) {
    await db.update(schema.visitors).set({ lastSeenAt: new Date() }).where(eq(schema.visitors.id, ctx.visitor.id));
  }
  const starrer = ctx.visitor ?? (ctx.admin ? await adminVisitor(g.id, false) : null);
  const items = (await loadGalleryItems(g.id, starrer?.id ?? null)).filter((i) => inScope(ctx, i.id));
  const title = ctx.scope ? ctx.scope.folderName : g.name;
  const formats = (ctx.admin ? [...FORMATS] : FORMATS.filter((f) => g.allowedFormats.includes(f))).map((f) => ({ value: f, label: FORMAT_LABELS[f] }));

  return (
    <main>
      <GalleryTheme theme={g.theme} />
      {ctx.admin && !ctx.visitor && (
        <p className="banner">Admin preview: this is what {ctx.scope ? "people with this folder link" : "clients"} see. Your stars are saved as &quot;Photographer&quot;. <Link href={`/admin/galleries/${g.id}`}>Back to managing this gallery</Link></p>
      )}
      <header className="page-head">
        <div>
          <h1>{title}</h1>
          {ctx.scope && <p className="muted">{g.name}</p>}
          <p className="muted">
            {items.length} {items.length === 1 ? "item" : "items"}
            {g.expiresAt && <> · Available until {g.expiresAt.toLocaleDateString()}</>}
          </p>
        </div>
        <ThemeToggle />
      </header>
      {items.length === 0 && <p>No photos yet{g.lastSyncedAt ? "" : " (the gallery is being prepared, refresh in a minute)"}.</p>}
      <GalleryClient
        slug={slug}
        items={items}
        canStar={g.starsEnabled}
        showStars={g.starsEnabled}
        showComments={g.commentsEnabled}
        downloadsEnabled={g.downloadsEnabled || ctx.admin}
        formats={formats}
        convertLimit={workerEnabled() ? null : convertLimit()}
        folders={ctx.scope ? [] : (await listFolders(g.id, { clientVisibleOnly: true })).map(({ id, name, itemIds }) => ({ id, name, itemIds }))}
        initialFolder={ctx.scope ? null : f ?? null}
      />
    </main>
  );
}
