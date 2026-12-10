import "server-only";
/**
 * Loads today's sign reading for the public horoscope pages. Never throws:
 * a missing reading (engine off, DB down) shows a "being prepared" note
 * instead of an error page, so the URL never returns 500 to Google.
 */
import { rashifalService, type SignRashifalView } from "@/modules/rashifal";
import { ZODIAC, type ZodiacSign } from "@/lib/zodiac";

export async function readingFor(sign: number, lang: "en" | "hi"): Promise<SignRashifalView | null> {
  try {
    const r = await rashifalService.forSign(sign, lang);
    return r.ok ? r.value : null;
  } catch {
    return null;
  }
}

export async function allReadings(lang: "en" | "hi"): Promise<{ sign: ZodiacSign; r: SignRashifalView | null }[]> {
  return Promise.all(ZODIAC.map(async (sign) => ({ sign, r: await readingFor(sign.i, lang) })));
}
