import { isAdmin } from "@/lib/auth";
import { starsCsv } from "@/lib/admin-data";
import { attachment } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  if (!(await isAdmin())) return new Response("Forbidden", { status: 403 });
  const { id } = await params;
  const visitor = new URL(req.url).searchParams.get("visitor");
  const csv = await starsCsv(id, visitor);
  return new Response(csv, { headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": attachment(`starred-${id}${visitor ? "-" + visitor : ""}.csv`) } });
}
