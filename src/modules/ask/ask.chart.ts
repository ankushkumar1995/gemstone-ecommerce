import "server-only";

/**
 * The chart facts the AI reads from. Computed here, never by the AI:
 * planets in signs (Lahiri), lagna and whole-sign houses when the birth time
 * and place are known, Moon nakshatra, current Vimshottari dasha, today's
 * gochar from the Moon and Sade Sati. No name, phone or place is sent to the AI.
 */
import { computeKundli, RASHIS, type KundliResult } from "@/lib/astrology/vedic";
import { readGochar } from "@/lib/astrology/gochar";
import { resolveBirth } from "@/lib/astrology/birth";

export interface AskProfile { dob: string; birthTime: string; timeAccuracy: string; gender: string; birthPlace: string; language?: string }

export interface ChartFacts {
  text: string;
  moonSign: string;
  lagna: string | null;
  dasha: string | null;
}

const DASHA: { lord: string; years: number }[] = [
  { lord: "Ketu", years: 7 }, { lord: "Venus", years: 20 }, { lord: "Sun", years: 6 }, { lord: "Moon", years: 10 }, { lord: "Mars", years: 7 },
  { lord: "Rahu", years: 18 }, { lord: "Jupiter", years: 16 }, { lord: "Saturn", years: 19 }, { lord: "Mercury", years: 17 },
];
const YEAR_MS = 365.25 * 86_400_000;
const NAK = 360 / 27;
const month = (t: number) => new Date(t).toLocaleDateString("en-IN", { month: "short", year: "numeric", timeZone: "Asia/Kolkata" });

/** Current Vimshottari mahadasha and antardasha from the Moon's longitude at birth. */
export function vimshottari(moonLon: number, birth: Date, now = new Date()): { md: string; mdEnd: number; ad: string; adEnd: number } | null {
  const idx = Math.floor(moonLon / NAK) % 27;
  const start = idx % 9;
  const doneFrac = (moonLon % NAK) / NAK;
  // The dasha running at birth had started before birth by the part already done.
  let t = birth.getTime() - doneFrac * DASHA[start].years * YEAR_MS;
  for (let i = 0; i < 30; i++) {
    const md = DASHA[(start + i) % 9];
    const mdEnd = t + md.years * YEAR_MS;
    if (now.getTime() < mdEnd) {
      let a = t;
      const mi = (start + i) % 9;
      for (let j = 0; j < 9; j++) {
        const ad = DASHA[(mi + j) % 9];
        const adEnd = a + ((md.years * ad.years) / 120) * YEAR_MS;
        if (now.getTime() < adEnd) return { md: md.lord, mdEnd, ad: ad.lord, adEnd };
        a = adEnd;
      }
      return { md: md.lord, mdEnd, ad: md.lord, adEnd: mdEnd };
    }
    t = mdEnd;
  }
  return null;
}

const ageOf = (dob: string, now = new Date()) => {
  const [y, m, d] = dob.split("-").map(Number);
  if (!y || !m || !d) return null;
  let a = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) a--;
  return a >= 0 && a < 120 ? a : null;
};

export interface NatalChart { k: KundliResult; utc: Date; timeKnown: boolean; placeKnown: boolean }

/** The birth chart from saved birth details (IST). The place falls back to Delhi when it is not in the city list (then the lagna is not used). */
export function natalChart(p: Pick<AskProfile, "dob" | "birthTime" | "timeAccuracy" | "birthPlace">): NatalChart | null {
  const timeKnown = p.timeAccuracy !== "unknown";
  // Place: the city list knows "Noida", not always "Noida, Uttar Pradesh, India".
  const place = [p.birthPlace ?? "", (p.birthPlace ?? "").split(",")[0] ?? ""].map((s) => s.trim()).filter(Boolean);
  let resolved: ReturnType<typeof resolveBirth> | null = null;
  for (const pl of place) { const r = resolveBirth({ date: p.dob, time: p.birthTime, place: pl }); if (!("error" in r)) { resolved = r; break; } }
  const placeKnown = !!resolved && !("error" in resolved);
  let utc: Date;
  let lat = 28.61, lon = 77.21; // only used when the lagna is not shown
  if (resolved && !("error" in resolved)) { utc = resolved.utc; lat = resolved.latitude; lon = resolved.longitude; }
  else {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(p.dob);
    const t = /^(\d{2}):(\d{2})$/.exec(p.birthTime || "12:00") ?? ["", "12", "00"];
    if (!m) return null;
    utc = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +t[1], +t[2]) - 330 * 60_000);
  }
  if (Number.isNaN(utc.getTime())) return null;
  let k: KundliResult;
  try { k = computeKundli({ date: utc, latitude: lat, longitude: lon }); } catch { return null; }
  return { k, utc, timeKnown, placeKnown };
}

export function chartFacts(p: AskProfile, now = new Date()): ChartFacts | null {
  const c = natalChart(p);
  if (!c) return null;
  const { k, utc, timeKnown, placeKnown } = c;

  const showLagna = timeKnown && placeKnown;
  const base = showLagna ? k.ascendant.rashiIndex : k.moonSign.rashiIndex;
  const house = (sign: number) => ((sign - base + 12) % 12) + 1;
  const moon = k.planets.find((x) => x.planet === "Moon")!;
  const lines: string[] = [];
  const age = ageOf(p.dob, now);
  lines.push(`Person: ${age !== null ? `age ${age}, ` : ""}${p.gender === "male" ? "male" : p.gender === "female" ? "female" : "gender not given"}.`);
  lines.push(showLagna
    ? `Lagna (ascendant): ${k.ascendant.rashi}. Houses are whole-sign from the lagna.`
    : `Lagna: not known (${timeKnown ? "birth place not found" : "birth time not known"}). Houses below are counted from the Moon sign (Chandra lagna).`);
  lines.push(`Moon sign (rashi): ${k.moonSign.rashi}; nakshatra ${k.nakshatra.name} pada ${k.nakshatra.pada} (lord ${k.nakshatra.lord})${timeKnown ? "" : "; the Moon sign may be the next or previous sign because the birth time is not known"}.`);
  lines.push(`Sun sign: ${k.sunSign.rashi}.`);
  lines.push("Planets at birth:");
  for (const x of k.planets) lines.push(`- ${x.planet}: ${x.rashi} ${x.degreeInSign.toFixed(0)}°, house ${house(x.rashiIndex)}${x.retrograde && x.planet !== "Rahu" && x.planet !== "Ketu" ? ", retrograde" : ""}`);

  let dasha: string | null = null;
  if (timeKnown) {
    const v = vimshottari(moon.longitude, utc, now);
    if (v) {
      dasha = `${v.md} mahadasha (till ${month(v.mdEnd)}), ${v.ad} antardasha (till ${month(v.adEnd)})`;
      lines.push(`Current Vimshottari dasha: ${dasha}${p.timeAccuracy === "approximate" ? " (birth time approximate: dates may shift by some months)" : ""}.`);
    }
  } else {
    lines.push("Dasha: not given (birth time not known). Do not name a dasha.");
  }

  const g = readGochar(k.moonSign.rashiIndex, now);
  lines.push(`Today's gochar (transits) counted from the Moon sign ${RASHIS[k.moonSign.rashiIndex]}:`);
  for (const c of g.current.filter((c) => ["Saturn", "Jupiter", "Rahu", "Ketu", "Mars"].includes(c.planet))) {
    lines.push(`- ${c.planet} (${c.hindi}) in ${c.signName}, ${c.house} from Moon, ${c.effect}${c.retrograde ? ", retrograde" : ""}${c.until ? `, until ${month(Date.parse(c.until))}` : ""}`);
  }
  const ss = g.sadeSati;
  lines.push(ss.active ? `Shani ${ss.kind === "sade_sati" ? `Sade Sati is running (${ss.phase} phase)` : ss.kind === "ashtama" ? "Ashtama Shani (Saturn 8th from Moon) is running" : "Kantak Shani is running"}${ss.until ? ` until ${month(Date.parse(ss.until))}` : ""}.` : "Sade Sati: not running now.");
  lines.push(`Today: ${now.toLocaleDateString("en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })}.`);

  return { text: lines.join("\n"), moonSign: k.moonSign.rashi, lagna: showLagna ? k.ascendant.rashi : null, dasha };
}
