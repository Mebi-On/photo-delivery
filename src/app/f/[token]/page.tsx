/** Folder share link: the gallery page, limited to one folder ("~<token>" key). */
import GalleryPage from "../../g/[slug]/page";
import type { Metadata } from "next";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

export default async function LinkPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ f?: string }> }) {
  const { token } = await params;
  return GalleryPage({ params: Promise.resolve({ slug: `~${token}` }), searchParams });
}
