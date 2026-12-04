/**
 * /api/v1/account/rashifal/prefs  (signed-in customer)
 *   GET                         → { on, time, times, enabled }
 *   PUT { time?: "07:00", on?: boolean } → same. `time` must be one of `times`.
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { parse } from "@/core/validation";
import { requireCustomer } from "@/modules/customer-auth";
import { rashifalService } from "@/modules/rashifal";

export const dynamic = "force-dynamic";

const schema = z.object({ time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM").optional(), on: z.boolean().optional() });

export async function GET() {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const out = jsonOk(await rashifalService.prefs(g.value.customerId));
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}

export async function PUT(request: NextRequest) {
  const g = await requireCustomer();
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await request.json().catch(() => null));
  if (!p.ok) return jsonError(p.error);
  const r = await rashifalService.setPrefs(g.value.customerId, p.value);
  return r.ok ? jsonOk(r.value) : jsonError(r.error);
}