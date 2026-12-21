import ViewerPage from "../../../../g/[slug]/i/[itemId]/page";

export const dynamic = "force-dynamic";

export default async function LinkViewerPage({ params }: { params: Promise<{ token: string; itemId: string }> }) {
  const { token, itemId } = await params;
  return ViewerPage({ params: Promise.resolve({ slug: `~${token}`, itemId }) });
}
