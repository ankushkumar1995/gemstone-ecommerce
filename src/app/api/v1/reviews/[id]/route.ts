/**
 * /api/v1/reviews/:id  (admin)
 *   GET    (reviews:view)    one review
 *   PATCH  (reviews:edit)    { status?, reply? }  moderate / reply (audited)
 *   DELETE (reviews:delete)  remove (audited)
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { reviewService, updateReviewSchema } from "@/modules/reviews";
export const dynamic = "force-dynamic";
type P = { params: Promise<{ id: string }> };
export async function GET(_req: NextRequest, { params }: P) {
  const g = await requireAdmin("reviews:view");
  if (!g.ok) return jsonError(g.error);
  const r = await reviewService.getById((await params).id);
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}
export async function PATCH(request: NextRequest, { params }: P) {
  const g = await requireAdmin("reviews:edit");
  if (!g.ok) return jsonError(g.error);
  const p = parse(updateReviewSchema, await request.json().catch(() => null));
  if (!p.ok) return jsonError(p.error);
  const r = await reviewService.update((await params).id, p.value, g.value.session.user.name);
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}
export async function DELETE(_req: NextRequest, { params }: P) {
  const g = await requireAdmin("reviews:delete");
  if (!g.ok) return jsonError(g.error);
  const r = await reviewService.remove((await params).id, g.value.session.user.name);
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}