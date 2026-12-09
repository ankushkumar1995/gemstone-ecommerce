/** GET /api/v1/astrologer/statements/:month  (partner; month = YYYY-MM, IST) → the full statement. */
import type { NextRequest } from "next/server";
import { jsonError, toResponse } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { statementService } from "@/modules/partner-statements";

export const dynamic = "force-dynamic";

export async function GET(_r: NextRequest, ctx: { params: Promise<{ month: string }> }) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const out = toResponse(await statementService.statement(g.value.astrologer.id, (await ctx.params).month));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
