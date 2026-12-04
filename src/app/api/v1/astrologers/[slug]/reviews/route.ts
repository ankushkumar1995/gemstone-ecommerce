/**
 * GET /api/v1/astrologers/:slug/reviews?before=&stars=&limit=  (public)
 *   → { summary: { avg, count, dist }, reviews, nextBefore }
 * Only customers who had a paid consultation can rate (enforced when rating);
 * names are first names only, never a phone or email.
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { astrologerService } from "@/modules/astrologers";
import { consultService } from "@/modules/consultations";
export const dynamic = "force-dynamic";
export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const a = await astrologerService.getPublic((await params).slug.slice(0, 120));
  if (!a.ok) return jsonError(a.error);
  const sp = request.nextUrl.searchParams;
  const r = await consultService.publicReviews(a.value.id, { before: sp.get("before") ?? undefined, stars: Number(sp.get("stars") ?? 0) || undefined, limit: Number(sp.get("limit") ?? 10) || 10 });
  const out = jsonOk(r);
  out.headers.set("Cache-Control", "public, max-age=30, s-maxage=60");
  return out;
}