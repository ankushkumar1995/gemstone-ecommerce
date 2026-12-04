/**
 * /api/v1/astrologer/appointments/prefs  (partner)
 *   GET → { prefs, platform: { enabled, durations, minNoticeHours, maxDaysAhead, bufferMin, ... } }
 *   PUT { enabled?, channels?, durations?, maxPerDay?, minNoticeHours? } → { prefs }
 */
import type { NextRequest } from "next/server";
import { z } from "zod";
import { jsonError, jsonOk } from "@/core/http";
import { parse } from "@/core/validation";
import { requireAstrologer } from "@/modules/astrologer-auth";
import { astroSettingsService } from "@/modules/astro-settings";
import { appointmentService } from "@/modules/appointments";

export const dynamic = "force-dynamic";
const schema = z.object({
  enabled: z.boolean().optional(),
  channels: z.object({ chat: z.boolean(), call: z.boolean(), video: z.boolean() }).partial().optional(),
  durations: z.array(z.number().int().min(5).max(180)).max(6).optional(),
  maxPerDay: z.number().int().min(0).max(40).optional(),
  minNoticeHours: z.number().int().min(0).max(72).optional(),
});

export async function GET() {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const st = await astroSettingsService.get();
  const out = jsonOk({ prefs: await appointmentService.prefs(g.value.astrologer.id), platform: st.appointments, callsOn: { call: st.calls.voice, video: st.calls.video } });
  out.headers.set("Cache-Control", "private, no-store");
  return out;
}

export async function PUT(request: NextRequest) {
  const g = await requireAstrologer();
  if (!g.ok) return jsonError(g.error);
  const p = parse(schema, await request.json().catch(() => null));
  if (!p.ok) return jsonError(p.error);
  const r = await appointmentService.setPrefs(g.value.astrologer.id, p.value);
  return r.ok ? jsonOk({ prefs: r.value }) : jsonError(r.error);
}