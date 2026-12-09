/** GET /api/v1/astrologer/statements  (partner) → { months, mode, profile } last 12 months with activity. */
import { jsonError, jsonOk } from "@/core/http";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { statementService } from "@/modules/partner-statements";

export const dynamic = "force-dynamic";

export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const id = g.value.astrologer.id;
  const [m, profile] = await Promise.all([statementService.months(id), statementService.profile(id)]);
  const out = jsonOk({ ...m, profile });
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
