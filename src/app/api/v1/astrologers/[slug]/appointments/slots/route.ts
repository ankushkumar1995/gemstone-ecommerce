/**
 * GET /api/v1/astrologers/:slug/appointments/slots?channel=chat|call|video&minutes=30  (public)
 *   → { days: [{ date, label, slots: [{ at, label }] }], pricePaise }
 *   Free start times (IST, 15-minute grid) inside the astrologer's hours, not on leave,
 *   not taken, after the notice time and within the booking window.
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { astrologerService } from "@/modules/astrologers";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: Promise<{ slug: string }> }) {
  const a = await astrologerService.getPublic((await params).slug.slice(0, 120));
  if (!a.ok) return jsonError(a.error);
  const sp = request.nextUrl.searchParams;
  const channel = sp.get("channel");
  const minutes = Number(sp.get("minutes"));
  if (channel !== "chat" && channel !== "call" && channel !== "video") return jsonError(AppErrors.validation("Pick chat, call or video"));
  if (!Number.isInteger(minutes)) return jsonError(AppErrors.validation("Pick a length"));
  const r = await appointmentService.slots(a.value.id, channel, minutes);
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk(r.value);
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}