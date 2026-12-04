/**
 * GET /api/v1/admin/consultations/:id/recording  (consultations:edit)
 *   → { url, expiresIn, startedAt, endedAt }  a 5-minute link to play the call's sound recording.
 * Every play is written to the activity log with the admin's name.
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { requireAdmin } from "@/modules/admin-auth/guard";
import { callRecordingLink } from "@/modules/consultations";
export const dynamic = "force-dynamic";
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = await requireAdmin("consultations:edit");
  if (!g.ok) return jsonError(g.error);
  const r = await callRecordingLink((await params).id, g.value.session.user.name);
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk(r.value);
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}