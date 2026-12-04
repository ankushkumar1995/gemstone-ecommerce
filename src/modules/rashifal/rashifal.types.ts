/**
 * Personal daily rashifal ("Aaj ka din").
 *
 * The numbers (day score, area scores, factors) are always computed here from
 * the chart: the birth Moon sign and nakshatra, the running Vimshottari dasha,
 * today's Moon (Chandra gochar, tara bala, Chandrashtama) and the slow transits
 * (Shani, Guru, Rahu, Ketu, Mangal, Sade Sati). The words come from the AI when
 * the admin allows it, else from written rules. The AI text is shared by
 * everyone whose day facts are the same (date, language, Moon sign, nakshatra,
 * mahadasha, antardasha), so the cost grows with the number of different
 * charts, not with the number of people.
 */
import type { SadeSati } from "@/lib/astrology/gochar";

export type RLang = "en" | "hi" | "hinglish";
export const R_LANGS: RLang[] = ["en", "hi", "hinglish"];
export type AreaKey = "career" | "money" | "love" | "health";
export const AREAS: AreaKey[] = ["career", "money", "love", "health"];
export type Effect = "good" | "neutral" | "caution";

/** The words of one day. */
export interface DayText {
  headline: string;
  summary: string;
  areas: Record<AreaKey, string>;
  do: string;
  avoid: string;
  remedy: string;
}

/** Everything about the day that comes from the shared facts (no personal dates). */
export interface DayCore {
  date: string;
  sign: number;
  nak: number | null;
  md: string | null;
  ad: string | null;
  /** Today's Moon, counted from the birth Moon. */
  house: number;
  transitSign: number;
  transitNak: number;
  tara: number | null;
  chandrashtama: boolean;
  moonEffect: Effect;
  taraEffect: Effect | null;
  dashaEffect: Effect | null;
  slow: { planet: string; sign: number; house: number; effect: Effect; retrograde: boolean }[];
  sadeSati: SadeSati;
  score: number;
  areas: Record<AreaKey, number>;
  weekdayLord: string;
}

export interface RashifalFactor { key: string; title: string; value: string; note: string; effect: Effect }

export interface RashifalView {
  date: string;
  lang: RLang;
  source: "ai" | "rules";
  score: number;
  headline: string;
  summary: string;
  areas: { key: AreaKey; label: string; score: number; text: string }[];
  do: string;
  avoid: string;
  remedy: string;
  lucky: { colour: string; number: number };
  natal: { sign: number; signName: string; nakshatra: string; uncertain: boolean; lagna: string | null; timeKnown: boolean };
  dasha: { md: string; ad: string; mdEnd: string; adEnd: string } | null;
  today: { sign: number; signName: string; nakshatra: string; house: number; chandrashtama: boolean };
  factors: RashifalFactor[];
  week: { date: string; score: number }[];
  disclaimer: string;
  alert: { on: boolean; time: string; times: string[] };
}

export interface SignRashifalView {
  date: string;
  lang: RLang;
  source: "ai" | "rules";
  sign: number;
  signName: string;
  score: number;
  headline: string;
  summary: string;
  areas: { key: AreaKey; label: string; score: number; text: string }[];
  do: string;
  avoid: string;
  remedy: string;
  lucky: { colour: string; number: number };
  disclaimer: string;
}
