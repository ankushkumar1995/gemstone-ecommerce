/** POST /api/v1/astrologer/health/:id  (partner) { text } → appeal a strike or penalty (once, within the window). */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { healthService } from "@/modules/partner-health";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const schema = z.object({ text: z.string().max(1000) });

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await healthService.appeal(g.value.astrologer.id, (await ctx.params).id, p.value.text));
}
