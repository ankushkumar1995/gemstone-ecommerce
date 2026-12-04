/**
 * GET /api/v1/rashifal/sign/:sign?lang=en|hi|hinglish  (public)
 *   :sign is 0-11 (Aries … Pisces). Today's rashifal for that Moon sign.
 *   The words are shared and cached, so this costs at most 36 AI writings a day.
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { rashifalService } from "@/modules/rashifal";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, ctx: { params: Promise<{ sign: string }> }) {
  const { sign } = await ctx.params;
  const r = await rashifalService.forSign(/^\d{1,2}$/.test(sign) ? Number(sign) : -1, request.nextUrl.searchParams.get("lang"));
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk(r.value);
  // Same for everyone today; the words may improve once the AI finishes, so keep it short.
  out.headers.set("Cache-Control", r.value.source === "ai" ? "public, max-age=600, s-maxage=600" : "public, max-age=60, s-maxage=60");
  return out;
}