/** GET /api/v1/astrologer/health  (partner) → strikes, warnings, penalties, complaints, filed reports, rules. */
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { healthService } from "@/modules/partner-health";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const out = jsonOk(await healthService.forPartner(g.value.astrologer.id));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
