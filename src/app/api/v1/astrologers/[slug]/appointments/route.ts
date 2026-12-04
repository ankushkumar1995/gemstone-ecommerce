/**
 * GET /api/v1/astrologers/:slug/appointments  (public)
 *   → { on, channels, durations, prices: { "chat:30": paise }, rates, policy }
 *   What can be booked with this astrologer and the rules (cancel, no-show, join).
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { astrologerService } from "@/modules/astrologers";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const a = await astrologerService.getPublic((await params).slug.slice(0, 120));
  if (!a.ok) return jsonError(a.error);
  const out = jsonOk({ astrologerId: a.value.id, ...(await appointmentService.info(a.value.id)) });
  out.headers.set("Cache-Control", "public, max-age=30, s-maxage=30");
  return out;
}