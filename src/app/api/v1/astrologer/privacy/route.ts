/** /api/v1/astrologer/privacy  (partner) GET → consents, exports, deletion, balance, blockers, rules; PATCH { marketing?, whatsapp?, research? } */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body } from "@/modules/astrologer-auth/http";
import { partnerPrivacyService } from "@/modules/partner-privacy";

export const dynamic = "force-dynamic";
const schema = z.object({ marketing: z.boolean().optional(), whatsapp: z.boolean().optional(), research: z.boolean().optional() });

export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const out = jsonOk(await partnerPrivacyService.state(g.value.astrologer.id));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}

export async function PATCH(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return jsonOk(await partnerPrivacyService.setConsents(g.value.astrologer.id, p.value));
}
