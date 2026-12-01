/**
 * GET /api/v1/admin/ask?status=&topic=&reported=1&customerId=&before=  (consultations:view)
 *   → { stats (last 30 days), rows, nextBefore }
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { askAdmin } from "@/modules/ask";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const g = await requireAdmin("consultations:view");
  if (!g.ok) return jsonError(g.error);
  const sp = request.nextUrl.searchParams;
  const str = (k: string) => { const v = sp.get(k)?.trim(); return v ? v.slice(0, 40) : undefined; };
  const [stats, list] = await Promise.all([
    sp.get("before") ? Promise.resolve(null) : askAdmin.stats(30),
    askAdmin.list({ status: str("status"), topic: str("topic"), customerId: str("customerId"), reported: sp.get("reported") === "1", before: str("before") }),
  ]);
  const out = jsonOk({ stats, ...list });
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}