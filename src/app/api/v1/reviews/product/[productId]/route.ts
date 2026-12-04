/**
 * GET /api/v1/reviews/product/:productId?before=&stars=&limit=  (public)
 *   → { summary: { avg, count, dist }, reviews, nextBefore }  approved reviews, newest first.
 *   Signed in: also { me: { canReview, reason, mine } }.
 */
import type { NextRequest } from "next/server";
import { jsonOk } from "@/core/http";
import { reviewService } from "@/modules/reviews";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ productId: string }> }) {
  const { productId } = await params;
  const sp = request.nextUrl.searchParams;
  const stars = Number(sp.get("stars") ?? 0) || undefined;
  const list = await reviewService.publicList(productId.slice(0, 64), { before: sp.get("before") ?? undefined, stars, limit: Number(sp.get("limit") ?? 10) || 10 });
  // ?me=1: the caller is signed in and wants its own state; 401 lets the client refresh its session.
  let me = null;
  const { requireCustomer } = await import("@/modules/customer-auth");
  const g = await requireCustomer().catch(() => null);
  if (sp.get("me") === "1" && g && !g.ok) {
    const { jsonError } = await import("@/core/http");
    return jsonError(g.error);
  }
  if (g?.ok) me = await reviewService.eligibility(g.value.customerId, productId.slice(0, 64));
  const out = jsonOk({ ...list, me });
  // Answer depends on who asks (the "me" part): never cached in between.
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
/** DELETE: remove my review of this product. */
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ productId: string }> }) {
  const { requireCustomer } = await import("@/modules/customer-auth");
  const { jsonError } = await import("@/core/http");
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const r = await reviewService.deleteMine(g.value.customerId, (await params).productId.slice(0, 64));
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}