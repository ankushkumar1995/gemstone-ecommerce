/** /api/v1/astrologer/follow-ups/prefs  (approved partner) GET → { prefs, rules }; PATCH { offer?, windowHours? } */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { followUpService } from "@/modules/follow-ups";

export const dynamic = "force-dynamic";
const schema = z.object({ offer: z.boolean().optional(), windowHours: z.union([z.literal(24), z.literal(48), z.literal(72)]).optional() });

export async function GET() {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  return jsonOk(await followUpService.prefs(g.value.astrologer.id));
}

export async function PATCH(request: NextRequest) {
  const g = await requireAstrologer({ approved: true });
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return jsonOk(await followUpService.savePrefs(g.value.astrologer.id, p.value));
}
