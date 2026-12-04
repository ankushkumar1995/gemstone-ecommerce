/** GET /api/v1/astrologer/appointments?scope=upcoming|past&before=  (partner) → { items, nextBefore, summary } */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const sp = request.nextUrl.searchParams;
  const out = jsonOk(await appointmentService.forAstrologer(g.value.astrologer.id, sp.get("scope") === "past" ? "past" : "upcoming", sp.get("before") ?? undefined));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}