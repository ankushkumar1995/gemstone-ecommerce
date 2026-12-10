/**
 * /api/v1/astrologer/privacy/deletion  (partner)
 *   POST { password, confirm: "DELETE", reason, note? } → schedule deletion (profile goes offline at once)
 *   DELETE                                              → cancel it during the grace period
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, toResponse } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { body, limit } from "@/modules/astrologer-auth/http";
import { partnerPrivacyService } from "@/modules/partner-privacy";

export const dynamic = "force-dynamic";
const schema = z.object({ password: z.string().min(1, "Enter your password").max(200), confirm: z.string().max(10), reason: z.string().trim().min(2).max(120), note: z.string().max(500).optional() });

export async function POST(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const rl = limit(request, `astro:delete:${g.value.astrologer.id}`, 5, 3600);
  if (rl) return jsonError(rl);
  const p = parse(schema, await body(request));
  if (!p.ok) return jsonError(p.error);
  return toResponse(await partnerPrivacyService.requestDeletion(g.value.astrologer.id, p.value));
}

/** GET → { deletion } the open request or null (light, for the banner on every page). */
export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  return toResponse(await partnerPrivacyService.openDeletion(g.value.astrologer.id));
}

export async function DELETE() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  return toResponse(await partnerPrivacyService.cancelDeletion(g.value.astrologer.id));
}
