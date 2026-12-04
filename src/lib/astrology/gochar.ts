/**
 * Gochar (transits) read from the natal Moon sign, the way Indian astrologers
 * read day-to-day results (Chandra lagna).
 *
 *  • Sign changes (ingress) and retrograde / direct stations of the grahas,
 *    found by daily sampling and refined by bisection to within ~15 minutes.
 *  • The house counted from the natal Moon and its classical result
 *    (favourable houses per graha, Phaladeepika ch. 26).
 *  • Sade Sati (Saturn in 12th, 1st, 2nd from Moon), Kantak / Ashtama Shani
 *    (4th, 8th), with the phase.
 * The timeline is the same for everyone and is computed once a day per server;
 * a person's reading only maps it to their Moon sign.
 */
import { RASHIS, siderealPositions, type PlanetName } from "./vedic";

export type GocharPlanet = "Saturn" | "Jupiter" | "Rahu" | "Ketu" | "Mars" | "Sun" | "Venus" | "Mercury";
export const GOCHAR_PLANETS: GocharPlanet[] = ["Saturn", "Jupiter", "Rahu", "Ketu", "Mars", "Sun", "Venus", "Mercury"];
/** Worth a push notification (slow, big changes). The rest show in the app only. */
export const ALERT_PLANETS: GocharPlanet[] = ["Saturn", "Jupiter", "Rahu", "Ketu", "Mars"];

export const HINDI_NAME: Record<GocharPlanet, string> = { Saturn: "Shani", Jupiter: "Guru", Rahu: "Rahu", Ketu: "Ketu", Mars: "Mangal", Sun: "Surya", Venus: "Shukra", Mercury: "Budh" };

/** Houses from the Moon where each graha gives good results (Phaladeepika). */
const GOOD: Record<GocharPlanet, number[]> = {
  Sun: [3, 6, 10, 11], Mars: [3, 6, 11], Mercury: [2, 4, 6, 8, 10, 11], Jupiter: [2, 5, 7, 9, 11],
  Venus: [1, 2, 3, 4, 5, 8, 9, 11, 12], Saturn: [3, 6, 11], Rahu: [3, 6, 11], Ketu: [3, 6, 11],
};
/** Houses that call for real care (classically the hardest). */
const HARD: Partial<Record<GocharPlanet, number[]>> = { Saturn: [1, 4, 8, 12], Jupiter: [8, 12], Rahu: [1, 8, 12], Ketu: [1, 8, 12], Mars: [1, 8, 12], Sun: [8, 12] };

const TOPIC: Record<number, string> = {
  1: "health, confidence and how you feel", 2: "money, family and speech", 3: "courage, effort, siblings and short travel",
  4: "home, mother, vehicles and peace of mind", 5: "children, studies, love and investments", 6: "health issues, debts, rivals and service",
  7: "marriage, partners and business deals", 8: "sudden events, health and hidden matters", 9: "luck, father, religion and long travel",
  10: "career, status and work", 11: "income, gains and wishes coming true", 12: "expenses, sleep, foreign travel and spiritual life",
};
const NATURE: Record<GocharPlanet, { good: string; bad: string; remedy: string; mantra: string }> = {
  Saturn: { good: "Steady progress from hard work; delays turn into results.", bad: "Slower results, more effort and responsibility. Be patient and disciplined.", remedy: "Saturday: serve the elderly or labourers, light a mustard-oil lamp, chant Shani mantra.", mantra: "Om Sham Shanaishcharaya Namah" },
  Jupiter: { good: "Growth, good advice and blessings; a good time to begin.", bad: "Guidance may mislead; avoid over-confidence and spending.", remedy: "Thursday: give yellow sweets or turmeric, respect teachers, chant Guru mantra.", mantra: "Om Graam Greem Graum Sah Gurave Namah" },
  Rahu: { good: "Bold gains, new contacts, success abroad or with technology.", bad: "Confusion, wrong shortcuts and fear. Check facts before big decisions.", remedy: "Saturday: feed birds, avoid alcohol, chant Rahu mantra or Durga Saptashati.", mantra: "Om Raam Rahave Namah" },
  Ketu: { good: "Sharp intuition, spiritual help, sudden solutions.", bad: "Detachment, sudden losses or small health issues. Keep faith.", remedy: "Feed dogs, offer to Ganesha, chant Ketu mantra.", mantra: "Om Kem Ketave Namah" },
  Mars: { good: "Energy and courage; you win over rivals.", bad: "Anger, quarrels, cuts or accidents. Drive carefully, keep calm.", remedy: "Tuesday: Hanuman Chalisa, donate red lentils.", mantra: "Om Kram Kreem Kraum Sah Bhaumaya Namah" },
  Sun: { good: "Recognition, support from seniors and government.", bad: "Ego clashes and low energy; respect seniors.", remedy: "Offer water to the Sun at sunrise, chant Aditya Hridayam.", mantra: "Om Hraam Hreem Hraum Sah Suryaya Namah" },
  Venus: { good: "Comfort, love, art and good purchases.", bad: "Overspending or relationship friction; keep balance.", remedy: "Friday: wear white, offer white sweets to Lakshmi.", mantra: "Om Draam Dreem Draum Sah Shukraya Namah" },
  Mercury: { good: "Clear thinking, good deals and communication.", bad: "Mistakes in papers and talk; re-check documents.", remedy: "Wednesday: feed cows green grass, chant Budh mantra.", mantra: "Om Braam Breem Braum Sah Budhaya Namah" },
};

export type Effect = "good" | "neutral" | "caution";
export const houseFrom = (moonSign: number, sign: number) => ((sign - moonSign + 12) % 12) + 1;
export const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
export function effectOf(p: GocharPlanet, house: number): Effect {
  if (GOOD[p].includes(house)) return "good";
  if (HARD[p]?.includes(house)) return "caution";
  return "neutral";
}
const signIdx = (lon: number) => Math.floor((((lon % 360) + 360) % 360) / 30);

/* ---------------- the shared timeline ---------------- */

export interface Station { planet: GocharPlanet; type: "ingress" | "retro" | "direct"; at: string; sign: number }
export interface Span { planet: GocharPlanet; sign: number; from: string; to: string | null }

const DAY = 86_400_000;
const PAST_DAYS = 900; // Saturn stays ~2.5 years in a sign
const FUTURE_DAYS = 420;

function refine(t0: number, t1: number, test: (t: number) => boolean): number {
  // test(t0) false, test(t1) true → first moment it becomes true (to ~15 min)
  let a = t0, b = t1;
  while (b - a > 15 * 60_000) { const m = (a + b) / 2; if (test(m)) b = m; else a = m; }
  return b;
}

type Timeline = { day: string; stations: Station[]; spans: Span[]; now: Record<PlanetName, number> };
/** A few days kept: around IST midnight both the UTC day and the IST day are asked for. */
const cache = new Map<string, Timeline>();

/** All sign changes and stations from ~2.5 years ago to ~14 months ahead (cached per UTC day). */
export function gocharTimeline(now = new Date()) {
  const day = now.toISOString().slice(0, 10);
  const hit = cache.get(day);
  if (hit) return hit;
  const start = Date.parse(`${day}T00:00:00Z`) - PAST_DAYS * DAY;
  const n = PAST_DAYS + FUTURE_DAYS;
  const pos: Record<PlanetName, number>[] = [];
  for (let i = 0; i <= n; i++) pos.push(siderealPositions(new Date(start + i * DAY)));
  const stations: Station[] = [];
  const spans: Span[] = [];
  for (const p of GOCHAR_PLANETS) {
    let spanFrom: number | null = null;
    let spanSign = signIdx(pos[0][p]);
    for (let i = 1; i <= n; i++) {
      const a = signIdx(pos[i - 1][p]), b = signIdx(pos[i][p]);
      if (a !== b) {
        const t = refine(start + (i - 1) * DAY, start + i * DAY, (tt) => signIdx(siderealPositions(new Date(tt))[p]) === b);
        stations.push({ planet: p, type: "ingress", at: new Date(t).toISOString(), sign: b });
        spans.push({ planet: p, sign: spanSign, from: spanFrom === null ? "" : new Date(spanFrom).toISOString(), to: new Date(t).toISOString() });
        spanFrom = t; spanSign = b;
      }
      // Stations (not for the Sun; the nodes move steadily backwards).
      if (p !== "Sun" && p !== "Rahu" && p !== "Ketu" && i >= 2) {
        const d1 = delta(pos[i - 1][p], pos[i - 2][p]), d2 = delta(pos[i][p], pos[i - 1][p]);
        if (d1 > 0 && d2 <= 0) stations.push({ planet: p, type: "retro", at: new Date(start + (i - 1) * DAY).toISOString(), sign: signIdx(pos[i - 1][p]) });
        if (d1 < 0 && d2 >= 0) stations.push({ planet: p, type: "direct", at: new Date(start + (i - 1) * DAY).toISOString(), sign: signIdx(pos[i - 1][p]) });
      }
    }
    spans.push({ planet: p, sign: spanSign, from: spanFrom === null ? "" : new Date(spanFrom).toISOString(), to: null });
  }
  stations.sort((x, y) => x.at.localeCompare(y.at));
  const tl: Timeline = { day, stations, spans, now: siderealPositions(now) };
  cache.set(day, tl);
  while (cache.size > 3) cache.delete(cache.keys().next().value as string);
  return tl;
}
const delta = (b: number, a: number) => ((b - a + 540) % 360) - 180;

/* ---------------- a person's reading ---------------- */

export interface GocharNow {
  planet: GocharPlanet; hindi: string; sign: number; signName: string; house: number; effect: Effect;
  retrograde: boolean; since: string | null; until: string | null; topic: string; text: string; remedy: string; mantra: string;
}
export interface GocharEvent {
  planet: GocharPlanet; hindi: string; type: Station["type"]; at: string; sign: number; signName: string; house: number; effect: Effect;
  title: string; text: string; important: boolean;
}
export interface SadeSati { active: boolean; phase: "rising" | "peak" | "setting" | null; kind: "sade_sati" | "kantak" | "ashtama" | null; until: string | null; next: string | null }

function readNow(p: GocharPlanet, moon: number, tl: ReturnType<typeof gocharTimeline>, now: Date): GocharNow {
  const lon = tl.now[p];
  const sign = signIdx(lon);
  const house = houseFrom(moon, sign);
  const eff = effectOf(p, house);
  const span = tl.spans.find((s) => s.planet === p && s.sign === sign && (!s.from || s.from <= now.toISOString()) && (!s.to || s.to > now.toISOString()));
  const past = tl.stations.filter((s) => s.planet === p && s.at <= now.toISOString() && s.type !== "ingress").pop();
  const retrograde = p === "Rahu" || p === "Ketu" ? true : past?.type === "retro";
  const n = NATURE[p];
  return {
    planet: p, hindi: HINDI_NAME[p], sign, signName: RASHIS[sign], house, effect: eff, retrograde,
    since: span?.from || null, until: span?.to ?? null, topic: TOPIC[house],
    text: `${HINDI_NAME[p]} (${p}) in your ${ordinal(house)} house from the Moon: ${TOPIC[house]}. ${eff === "good" ? n.good : eff === "caution" ? n.bad : `Mixed results; ${n.good.charAt(0).toLowerCase()}${n.good.slice(1)}`}`,
    remedy: n.remedy, mantra: n.mantra,
  };
}

function eventFor(s: Station, moon: number): GocharEvent {
  const house = houseFrom(moon, s.sign);
  const eff = effectOf(s.planet, house);
  const h = HINDI_NAME[s.planet];
  const n = NATURE[s.planet];
  let title: string, text: string;
  if (s.type === "ingress") {
    title = `${h} enters ${RASHIS[s.sign]}: your ${ordinal(house)} house`;
    text = `${TOPIC[house].charAt(0).toUpperCase()}${TOPIC[house].slice(1)}. ${eff === "good" ? n.good : eff === "caution" ? n.bad : "Mixed results for this area."}`;
    if (s.planet === "Saturn" && [12, 1, 2].includes(house)) { title = house === 12 ? `Sade Sati begins: ${h} enters your 12th` : house === 1 ? `Sade Sati peak: ${h} over your Moon` : `Last phase of Sade Sati: ${h} in your 2nd`; }
    if (s.planet === "Saturn" && house === 3) title = `Sade Sati ends: ${h} moves to your 3rd`;
    if (s.planet === "Saturn" && house === 8) title = `Ashtama Shani begins: ${h} in your 8th`;
    if (s.planet === "Saturn" && house === 4) title = `Kantak Shani begins: ${h} in your 4th`;
  } else {
    title = `${h} turns ${s.type === "retro" ? "retrograde (vakri)" : "direct (margi)"} in your ${ordinal(house)} house`;
    text = s.type === "retro" ? `Matters of ${TOPIC[house]} slow down and come back for review. Avoid rushing big decisions here.` : `Matters of ${TOPIC[house]} move forward again.`;
  }
  const important = ALERT_PLANETS.includes(s.planet) && (s.type === "ingress" || s.planet === "Saturn" || s.planet === "Jupiter");
  return { planet: s.planet, hindi: h, type: s.type, at: s.at, sign: s.sign, signName: RASHIS[s.sign], house, effect: eff, title, text, important };
}

export function sadeSatiFor(moon: number, tl: ReturnType<typeof gocharTimeline>, now = new Date()): SadeSati {
  const sat = signIdx(tl.now.Saturn);
  const h = houseFrom(moon, sat);
  const span = tl.spans.find((s) => s.planet === "Saturn" && s.sign === sat && (!s.to || s.to > now.toISOString()));
  const phase = h === 12 ? "rising" : h === 1 ? "peak" : h === 2 ? "setting" : null;
  const kind = phase ? "sade_sati" : h === 4 ? "kantak" : h === 8 ? "ashtama" : null;
  // When Saturn next enters the 12th from the Moon (within the window).
  const next = tl.stations.find((s) => s.planet === "Saturn" && s.type === "ingress" && s.at > now.toISOString() && houseFrom(moon, s.sign) === 12)?.at ?? null;
  return { active: !!phase, phase, kind, until: span?.to ?? null, next };
}

export function readGochar(moonSign: number, now = new Date()) {
  const tl = gocharTimeline(now);
  const nowIso = now.toISOString();
  return {
    current: GOCHAR_PLANETS.map((p) => readNow(p, moonSign, tl, now)),
    upcoming: tl.stations.filter((s) => s.at > nowIso).map((s) => eventFor(s, moonSign)).filter((e) => e.planet !== "Sun" || e.type === "ingress"),
    sadeSati: sadeSatiFor(moonSign, tl, now),
  };
}

/** Events from `from` to `to` worth a push for this Moon sign. */
export function alertsBetween(moonSign: number, from: Date, to: Date): GocharEvent[] {
  const tl = gocharTimeline(from);
  return tl.stations.filter((s) => s.at >= from.toISOString() && s.at < to.toISOString()).map((s) => eventFor(s, moonSign)).filter((e) => e.important);
}
