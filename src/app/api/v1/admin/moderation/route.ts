/** GET /api/v1/admin/moderation?status=open|actioned|dismissed&kind=&before=  → { stats (first page), rows, nextBefore } */
import type { NextRequest } from "next/server";
import { handle, jsonError, toResponse } from "@/core/http";
import { ok } from "@/core/result";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { reportService, REPORT_KINDS, type ReportKind, type ReportStatus } from "@/modules/content-reports";

export const dynamic = "force-dynamic";
const STATUSES: ReportStatus[] = ["open", "actioned", "dismissed"];

export async function GET(request: NextRequest) {
  return handle(async () => {
    const g = await requireAdmin("consultations:view");
    if (!g.ok) return jsonError(g.error);
    const q = request.nextUrl.searchParams;
    const status = q.get("status") as ReportStatus | null;
    const kind = q.get("kind") as ReportKind | null;
    const before = q.get("before");
    return toResponse(ok(await reportService.adminList({
      status: status && STATUSES.includes(status) ? status : undefined,
      kind: kind && REPORT_KINDS.includes(kind) ? kind : undefined,
      before: before && !Number.isNaN(Date.parse(before)) ? before : undefined,
    })));
  }, request);
}
