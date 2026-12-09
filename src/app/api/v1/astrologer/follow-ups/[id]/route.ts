/** POST /api/v1/astrologer/follow-ups/:id  (approved partner) { text } reply once, or { needsSession: true } */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { followUpService } from "@/modules/follow-ups";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ id: string }> };
const schema = z.union([z.object({ text: z.string().max(4000) }), z.object({ needsSession: z.literal(true) })]);

export async function POST(request: NextRequest, ctx: Ctx) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await followUpService.reply(g.value.astrologer.id, (await ctx.params).id, p.value));
}
