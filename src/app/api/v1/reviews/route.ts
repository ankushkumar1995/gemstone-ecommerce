/**
 * /api/v1/reviews
 *   GET  ?status=                          (admin, reviews:view)  all product reviews
 *   POST { productId, rating, title?, body } (customer)  write / edit my review (delivered orders only)
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { parse } from "@/core/validation";
import { rateLimit } from "@/core/rate-limit";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { requireCustomer } from "@/modules/customer-auth";
import { createReviewSchema, reviewService } from "@/modules/reviews";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest) {
  const g = await requireAdmin("reviews:view");
  if (!g.ok) return jsonError(g.error);
  const r = await reviewService.list({ status: request.nextUrl.searchParams.get("status") ?? undefined });
  const out = r.ok ? jsonOk(r.value) : jsonError(r.error);
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
export async function POST(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  if (!rateLimit(`review:${g.value.customerId}`, { limit: 10, windowSeconds: 600 }).allowed) return jsonError(AppErrors.rateLimited("Please wait a few minutes."));
  const p = parse(createReviewSchema, await request.json().catch(() => null));
  if (!p.ok) return jsonError(p.error);
  const r = await reviewService.upsertMine(g.value.customerId, { ...p.value, title: p.value.title || undefined });
  return r.ok ? jsonOk(r.value, 201) : jsonError(r.error);
}