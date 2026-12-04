import "server-only";
/**
 * The numbers of a day, from the shared facts only (Moon sign, nakshatra,
 * mahadasha, antardasha, date). Pure: the same facts always give the same day,
 * so the shared AI words always match the score.
 *
 *   Day score 1-10   Chandra gochar (house of today's Moon from the birth Moon)
 *                    + tara bala + Shani (Sade Sati, Ashtama, Kantak)
 *                    + Guru's transit + the mahadasha lord's transit.
 *   Areas 1-5        career, money, love, health: today's Moon house for that
 *                    area + the slow planets that rule it + tara.
 */
import { nakshatraOf, siderealPositions } from "@/lib/astrology/vedic";
import { readGochar, type GocharPlanet } from "@/lib/astrology/gochar";
import { AREAS, type AreaKey, type DayCore, type Effect } from "./rashifal.types";

const IST = 330 * 60_000;
const DAY = 86_400_000;
/** IST calendar date (yyyy-mm-dd) of an instant. */
export const istDate = (d = new Date()) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
/** 12:00 IST of an IST date: the day's Moon is read at noon so it stays the same all day. */
export const istNoon = (date: string) => new Date(Date.parse(`${date}T12:00:00+05:30`));
export const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);
/** The instant of HH:mm IST on an IST date. */
export const istAt = (date: string, hhmm: string) => Date.parse(`${date}T${hhmm}:00+05:30`);

/** Chandra gochar: 1, 3, 6, 7, 10, 11 favourable; 8 is Chandrashtama. */
const MOON_BASE: Record<number, number> = { 1: 7, 2: 5, 3: 8, 4: 5, 5: 5, 6: 8, 7: 7, 8: 2, 9: 6, 10: 8, 11: 9, 12: 4 };
/** Janma, Sampat, Vipat, Kshema, Pratyari, Sadhaka, Naidhana, Mitra, Param Mitra. */
const TARA_DELTA = [-0.5, 1, -1, 1, -1, 1, -1.5, 0.5, 1];
const WEEKDAY_LORD = ["Sun", "Moon", "Mars", "Mercury", "Jupiter", "Venus", "Saturn"];

const AREA_RULES: Record<AreaKey, { good: number[]; bad: number[]; planets: GocharPlanet[] }> = {
  career: { good: [3, 6, 10, 11], bad: [8, 12], planets: ["Saturn", "Sun", "Jupiter"] },
  money: { good: [2, 9, 11], bad: [8, 12], planets: ["Jupiter", "Venus", "Mercury"] },
  love: { good: [5, 7, 11], bad: [6, 8, 12], planets: ["Venus", "Mars", "Jupiter"] },
  health: { good: [3, 6, 11], bad: [8, 12], planets: ["Saturn", "Mars", "Sun"] },
};

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));
const val = (e: Effect | null | undefined) => (e === "good" ? 1 : e === "caution" ? -1 : 0);
export const moonEffectOf = (house: number): Effect => (MOON_BASE[house] >= 7 ? "good" : MOON_BASE[house] <= 4 ? "caution" : "neutral");

export interface NatalFacts { sign: number; nak: number | null; md: string | null; ad: string | null }
export type Gochar = ReturnType<typeof readGochar>;

/** Slow-planet picture for a Moon sign today (computed once and reused for the week strip). */
export const gocharFor = (sign: number, date: string): Gochar => readGochar(sign, istNoon(date));

export function dayCore(n: NatalFacts, date: string, g: Gochar = gocharFor(n.sign, date)): DayCore {
  const lon = siderealPositions(istNoon(date)).Moon;
  const transitSign = Math.floor((((lon % 360) + 360) % 360) / 30);
  const transitNak = nakshatraOf(lon).index;
  const house = ((transitSign - n.sign + 12) % 12) + 1;
  const tara = n.nak === null ? null : ((transitNak - n.nak + 27) % 27) % 9;
  const eff = (p: string): Effect | null => (g.current.find((c) => c.planet === p)?.effect as Effect | undefined) ?? null;
  const moonEffect = moonEffectOf(house);
  const taraEffect: Effect | null = tara === null ? null : TARA_DELTA[tara] > 0 ? "good" : TARA_DELTA[tara] <= -1 ? "caution" : "neutral";
  const dashaEffect: Effect | null = n.md ? (n.md === "Moon" ? moonEffect : eff(n.md) ?? "neutral") : null;
  const ss = g.sadeSati;
  const shani = ss.kind === "sade_sati" ? (ss.phase === "peak" ? -1 : -0.5) : ss.kind ? -0.5 : 0;

  const raw = MOON_BASE[house] + (tara === null ? 0 : TARA_DELTA[tara]) + shani + 0.5 * val(eff("Jupiter")) + 0.5 * val(dashaEffect);
  const score = clamp(Math.round(raw), 1, 10);

  const areas = Object.fromEntries(AREAS.map((a) => {
    const r = AREA_RULES[a];
    const m = r.good.includes(house) ? 1 : r.bad.includes(house) ? -1 : 0;
    const pl = r.planets.reduce((s, p) => s + 0.5 * val(eff(p)), 0);
    return [a, clamp(Math.round(3 + m + pl + 0.5 * val(taraEffect)), 1, 5)];
  })) as Record<AreaKey, number>;

  const weekday = istNoon(date).getUTCDay();
  return {
    date, sign: n.sign, nak: n.nak, md: n.md, ad: n.ad,
    house, transitSign, transitNak, tara, chandrashtama: house === 8, moonEffect, taraEffect, dashaEffect,
    slow: g.current.filter((c) => ["Saturn", "Jupiter", "Rahu", "Ketu", "Mars"].includes(c.planet)).map((c) => ({ planet: c.planet, sign: c.sign, house: c.house, effect: c.effect as Effect, retrograde: c.retrograde })),
    sadeSati: ss, score, areas, weekdayLord: WEEKDAY_LORD[weekday],
  };
}

/** Scores for the next 7 days (today first). The slow planets are taken from today. */
export function weekScores(n: NatalFacts, date: string, g: Gochar): { date: string; score: number }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const d = addDays(date, i);
    return { date: d, score: dayCore(n, d, g).score };
  });
}

/** The key of the shared words: everything the words may depend on, nothing personal. */
export const textKey = (c: Pick<DayCore, "date" | "sign" | "nak" | "md" | "ad">, lang: string) =>
  `${c.date}|${lang}|s${c.sign}|n${c.nak ?? "-"}|${c.md ?? "-"}|${c.ad ?? "-"}`;
