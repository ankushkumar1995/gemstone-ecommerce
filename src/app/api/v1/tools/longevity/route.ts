/**
 * /api/v1/tools/longevity  (public: app and website)
 *   GET  → questions, answer choices and settings (so app and web ask the same thing)
 *   POST → estimate from the answers. Nothing is stored or logged (health data).
 * Rate limited per IP so it cannot be used as a free bulk API.
 */
import type { NextRequest } from "next/server";
import { jsonError, jsonOk } from "@/core/http";
import { AppErrors } from "@/core/errors";
import { clientIp, rateLimit } from "@/core/rate-limit";
import { longevityService } from "@/modules/longevity";

export const dynamic = "force-dynamic";

export async function GET() {
  const out = jsonOk(await longevityService.config());
  out.headers.set("Cache-Control", "public, max-age=60, s-maxage=300");
  return out;
}

export async function POST(request: NextRequest) {
  const rl = rateLimit(`tools:longevity:${clientIp(request.headers)}`, { limit: 30, windowSeconds: 60 });
  if (!rl.allowed) return jsonError(AppErrors.rateLimited("Too many tries. Please wait a minute."));
  const body = await request.json().catch(() => null);
  const r = await longevityService.estimate(body);
  if (!r.ok) return jsonError(r.error);
  const out = jsonOk(r.value);
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}
