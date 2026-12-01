import "server-only";

/**
 * Personal gochar (transits) for a customer, read from their natal Moon sign
 * (from the birth details saved in astro_profiles), and the alert sweep that
 * sends a push 1-3 days before each important change (Shani, Guru, Rahu,
 * Ketu, Mangal changing sign; Shani and Guru turning vakri / margi).
 */
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { RASHIS, nakshatraOf, siderealPositions } from "@/lib/astrology/vedic";
import { alertsBetween, readGochar, type GocharEvent, type GocharNow, type SadeSati } from "@/lib/astrology/gochar";

export interface NatalMoon {
  sign: number; signName: string; degree: number; nakshatra: string;
  /** The birth time is not exact and the Moon is near a sign edge: it may be the next / previous sign. */
  uncertain: boolean; altSign: number | null; altSignName: string | null;
}
export interface GocharView {
  moon: NatalMoon;
  current: GocharNow[];
  upcoming: GocharEvent[];
  sadeSati: SadeSati;
  serverNow: string;
}

/** Birth details are Indian local time (IST, UTC+5:30). */
export function natalMoon(dob: string, birthTime: string, accuracy: string): NatalMoon | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dob);
  const t = /^(\d{2}):(\d{2})$/.exec(birthTime || "12:00");
  if (!m || !t) return null;
  const utc = Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]) - 330 * 60_000;
  const lon = siderealPositions(new Date(utc)).Moon;
  const sign = Math.floor(lon / 30);
  const degree = lon - sign * 30;
  // The Moon moves about 0.55° an hour: an unknown time (±12 h) can cross ~6.5°, an approximate one (±2 h) ~1.1°.
  const slack = accuracy === "exact" ? 0 : accuracy === "approximate" ? 1.1 : 6.5;
  const alt = degree < slack ? (sign + 11) % 12 : 30 - degree < slack ? (sign + 1) % 12 : null;
  return { sign, signName: RASHIS[sign], degree: Math.round(degree * 100) / 100, nakshatra: nakshatraOf(lon).name, uncertain: alt !== null, altSign: alt, altSignName: alt === null ? null : RASHIS[alt] };
}

async function profileOf(customerId: string) {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const { AstroProfileModel } = await import("@/modules/astro-profiles/astro-profile.model");
  return AstroProfileModel.findOne({ customerId, isPrimary: true }).lean<{ dob: string; birthTime: string; timeAccuracy: string; fullName: string }>();
}

export const gocharService = {
  async forCustomer(customerId: string, upcomingMonths = 12): Promise<Result<GocharView>> {
    const p = await profileOf(customerId);
    if (!p) return fail(AppErrors.validation("Add your birth details to see your gochar.", { reason: "NEED_PROFILE" }));
    const moon = natalMoon(p.dob, p.birthTime, p.timeAccuracy);
    if (!moon) return fail(AppErrors.validation("Your birth details look incomplete. Please check them.", { reason: "NEED_PROFILE" }));
    const now = new Date();
    const r = readGochar(moon.sign, now);
    const until = new Date(now.getTime() + upcomingMonths * 30 * 86_400_000).toISOString();
    return ok({ moon, current: r.current, upcoming: r.upcoming.filter((e) => e.at <= until), sadeSati: r.sadeSati, serverNow: now.toISOString() });
  },

  /**
   * Queue a push for each important change in the next 3 days, for everyone
   * with birth details. Idempotent (one key per person and event); the push
   * service applies the person's settings and quiet hours. At most hourly per server.
   */
  async sweep(): Promise<{ people: number; queued: number } | null> {
    if (Date.now() - lastSweep < 60 * 60_000) return null;
    lastSweep = Date.now();
    const { connectMongoose } = await import("@/core/db/mongoose");
    await connectMongoose();
    const { AstroProfileModel } = await import("@/modules/astro-profiles/astro-profile.model");
    const { pushService } = await import("@/modules/push");
    const now = new Date();
    const to = new Date(now.getTime() + 3 * 86_400_000);
    // The events are the same for everyone with the same Moon sign: work them out once per sign.
    const bySign = new Map<number, GocharEvent[]>();
    const eventsFor = (s: number) => { if (!bySign.has(s)) bySign.set(s, alertsBetween(s, now, to)); return bySign.get(s)!; };
    let people = 0, queued = 0;
    const cursor = AstroProfileModel.find({ isPrimary: true }).select("customerId dob birthTime timeAccuracy").lean().cursor();
    for await (const d of cursor as AsyncIterable<{ customerId: string; dob: string; birthTime: string; timeAccuracy: string }>) {
      const moon = natalMoon(d.dob, d.birthTime, d.timeAccuracy);
      if (!moon) continue;
      const evs = eventsFor(moon.sign);
      if (!evs.length) continue;
      people++;
      const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
      queued += await pushService.queue(evs.map((e) => ({
        customerId: d.customerId,
        key: `gochar:${d.customerId}:${e.planet}:${e.type}:${e.at.slice(0, 13)}`,
        group: "astro" as const,
        kind: `gochar_${e.type}`,
        title: `${e.title} (${day(e.at)})`,
        body: e.text.length > 170 ? `${e.text.slice(0, 167)}…` : e.text,
        url: "/gochar",
        inbox: true,
        ttlSec: 3 * 86_400,
        tag: `gochar:${e.planet}`,
      }))).catch(() => 0);
    }
    return { people, queued };
  },
};

let lastSweep = 0;
