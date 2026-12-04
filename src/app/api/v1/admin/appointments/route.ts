/** GET /api/v1/admin/appointments?status=&astrologerId=&before=  → { items, nextBefore, stats (30 days, first page) } */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";
const STATUSES = ["all", "confirmed", "live", "completed", "cancelled", "no_show_customer", "no_show_astrologer"];

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    const sp = request.nextUrl.searchParams;
    const status = sp.get("status") ?? "all";
    return toResponse(ok(await appointmentService.adminList({ status: STATUSES.includes(status) ? status : "all", astrologerId: sp.get("astrologerId") ?? undefined, before: sp.get("before") ?? undefined })));
  }, request);
}