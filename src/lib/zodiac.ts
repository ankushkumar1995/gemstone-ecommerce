/**
 * The 12 signs for the public horoscope pages: English and Hindi URL slugs,
 * names, Western date ranges (for "Aries horoscope" searches), Vedic ruling
 * planet, element and lucky gemstone. Index = rashifal engine sign (0 = Aries).
 */
export interface ZodiacSign {
  i: number;
  en: string;
  slug: string;
  hiSlug: string;
  hi: string;
  hinglish: string;
  symbol: string;
  dates: string;
  planet: string;
  planetHi: string;
  element: "Fire" | "Earth" | "Air" | "Water";
  gem: string;
}

export const ZODIAC: ZodiacSign[] = [
  { i: 0, en: "Aries", slug: "aries", hiSlug: "mesh", hi: "मेष", hinglish: "Mesh", symbol: "♈", dates: "Mar 21 – Apr 19", planet: "Mars (Mangal)", planetHi: "मंगल", element: "Fire", gem: "Red Coral (Moonga)" },
  { i: 1, en: "Taurus", slug: "taurus", hiSlug: "vrishabh", hi: "वृषभ", hinglish: "Vrishabh", symbol: "♉", dates: "Apr 20 – May 20", planet: "Venus (Shukra)", planetHi: "शुक्र", element: "Earth", gem: "Diamond or Opal" },
  { i: 2, en: "Gemini", slug: "gemini", hiSlug: "mithun", hi: "मिथुन", hinglish: "Mithun", symbol: "♊", dates: "May 21 – Jun 20", planet: "Mercury (Budh)", planetHi: "बुध", element: "Air", gem: "Emerald (Panna)" },
  { i: 3, en: "Cancer", slug: "cancer", hiSlug: "kark", hi: "कर्क", hinglish: "Kark", symbol: "♋", dates: "Jun 21 – Jul 22", planet: "Moon (Chandra)", planetHi: "चंद्र", element: "Water", gem: "Pearl (Moti)" },
  { i: 4, en: "Leo", slug: "leo", hiSlug: "simha", hi: "सिंह", hinglish: "Simha", symbol: "♌", dates: "Jul 23 – Aug 22", planet: "Sun (Surya)", planetHi: "सूर्य", element: "Fire", gem: "Ruby (Manik)" },
  { i: 5, en: "Virgo", slug: "virgo", hiSlug: "kanya", hi: "कन्या", hinglish: "Kanya", symbol: "♍", dates: "Aug 23 – Sep 22", planet: "Mercury (Budh)", planetHi: "बुध", element: "Earth", gem: "Emerald (Panna)" },
  { i: 6, en: "Libra", slug: "libra", hiSlug: "tula", hi: "तुला", hinglish: "Tula", symbol: "♎", dates: "Sep 23 – Oct 22", planet: "Venus (Shukra)", planetHi: "शुक्र", element: "Air", gem: "Diamond or Opal" },
  { i: 7, en: "Scorpio", slug: "scorpio", hiSlug: "vrishchik", hi: "वृश्चिक", hinglish: "Vrishchik", symbol: "♏", dates: "Oct 23 – Nov 21", planet: "Mars (Mangal)", planetHi: "मंगल", element: "Water", gem: "Red Coral (Moonga)" },
  { i: 8, en: "Sagittarius", slug: "sagittarius", hiSlug: "dhanu", hi: "धनु", hinglish: "Dhanu", symbol: "♐", dates: "Nov 22 – Dec 21", planet: "Jupiter (Guru)", planetHi: "गुरु", element: "Fire", gem: "Yellow Sapphire (Pukhraj)" },
  { i: 9, en: "Capricorn", slug: "capricorn", hiSlug: "makar", hi: "मकर", hinglish: "Makar", symbol: "♑", dates: "Dec 22 – Jan 19", planet: "Saturn (Shani)", planetHi: "शनि", element: "Earth", gem: "Blue Sapphire (Neelam)" },
  { i: 10, en: "Aquarius", slug: "aquarius", hiSlug: "kumbh", hi: "कुंभ", hinglish: "Kumbh", symbol: "♒", dates: "Jan 20 – Feb 18", planet: "Saturn (Shani)", planetHi: "शनि", element: "Air", gem: "Blue Sapphire (Neelam)" },
  { i: 11, en: "Pisces", slug: "pisces", hiSlug: "meen", hi: "मीन", hinglish: "Meen", symbol: "♓", dates: "Feb 19 – Mar 20", planet: "Jupiter (Guru)", planetHi: "गुरु", element: "Water", gem: "Yellow Sapphire (Pukhraj)" },
];

export const signBySlug = (s: string) => ZODIAC.find((z) => z.slug === s.toLowerCase()) ?? null;
export const signByHiSlug = (s: string) => ZODIAC.find((z) => z.hiSlug === s.toLowerCase()) ?? null;

/** Today in IST, e.g. "9 December 2026" (en) or "9 दिसंबर 2026" (hi). */
export function istLongDate(lang: "en" | "hi" = "en", d = new Date()) {
  return d.toLocaleDateString(lang === "hi" ? "hi-IN" : "en-IN", { day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" });
}
