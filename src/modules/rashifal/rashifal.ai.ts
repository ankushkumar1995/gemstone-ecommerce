import "server-only";
/**
 * The AI writes the words of one day from the computed facts. It never sees
 * a name, a birth date or a place, and never decides a number: the score and
 * the area scores are given, so the words always match the screen. The answer
 * goes through the same checks as Ask AstroUnkle (no fear, death, guarantees,
 * money amounts, contacts, bad words, talk about being an AI); one retry,
 * else the caller uses the written rules.
 */
import { z } from "zod";
import { geminiGenerate, GeminiError } from "@/core/ai/gemini";
import { postcheck } from "@/modules/ask/ask.safety";
import { planetName, remedyLord, signName, nakName } from "./rashifal.text";
import { AREAS, type DayCore, type DayText, type RLang } from "./rashifal.types";

const TARA = ["Janma", "Sampat", "Vipat", "Kshema", "Pratyari", "Sadhaka", "Naidhana", "Mitra", "Param Mitra"];
const ord = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;
const LEVEL = ["", "low", "below average", "average", "good", "very good"];

/** The facts as the AI reads them (English). Only what is in the shared key + the date. */
export function factsText(c: DayCore): string {
  const lines: string[] = [];
  const sn = (i: number) => `${signName(i, "en")} (${signName(i, "hinglish")})`;
  const pn = (p: string) => `${p} (${planetName(p, "hinglish")})`;
  lines.push("Use the names exactly as given here; do not change any sign, house or planet.");
  lines.push(`Date: ${new Date(`${c.date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Asia/Kolkata" })} (weekday lord ${c.weekdayLord}).`);
  lines.push(`Birth Moon sign (rashi): ${sn(c.sign)}${c.nak !== null ? `; birth nakshatra ${nakName(c.nak, "en")}` : ""}.`);
  lines.push(`Today's Moon (Chandra): in ${sn(c.transitSign)}, ${nakName(c.transitNak, "en")} nakshatra, the ${ord(c.house)} house from the birth Moon${c.chandrashtama ? " (CHANDRASHTAMA, Hindi चंद्राष्टम, never 'Chandrashtami': a day to avoid big decisions and new starts)" : ""}; ${c.moonEffect}.`);
  if (c.tara !== null) lines.push(`Tara bala today: ${TARA[c.tara]} (${c.taraEffect}).`);
  if (c.md) lines.push(`Running Vimshottari dasha: ${pn(c.md)} mahadasha, ${pn(c.ad ?? c.md)} antardasha; the mahadasha lord's transit is ${c.dashaEffect}.`);
  else lines.push("Dasha: not known (birth time not given). Do not name a dasha.");
  lines.push("Slow transits from the birth Moon:");
  for (const s of c.slow) lines.push(`- ${pn(s.planet)} in ${sn(s.sign)}, ${ord(s.house)} from the Moon, ${s.effect}${s.retrograde && s.planet !== "Rahu" && s.planet !== "Ketu" ? ", retrograde" : ""}`);
  const ss = c.sadeSati;
  lines.push(ss.kind === "sade_sati" ? `Shani Sade Sati running, ${ss.phase} phase.` : ss.kind === "ashtama" ? "Ashtama Shani running (Saturn 8th from the Moon)." : ss.kind === "kantak" ? "Kantak Shani running (Saturn 4th from the Moon)." : "No Sade Sati or Dhaiya now.");
  lines.push(`DAY SCORE (already decided, match its tone): ${c.score}/10.`);
  lines.push(`AREA SCORES (1-5, already decided, match each tone): ${AREAS.map((a) => `${a} ${c.areas[a]} (${LEVEL[c.areas[a]]})`).join(", ")}.`);
  const rl = remedyLord(c);
  lines.push(`REMEDY FOR TODAY: ${rl === "Shiva" ? "Lord Shiva (because of Chandrashtama)" : rl === "Saturn" && c.sadeSati.kind ? "Saturn (Shani), because Shani's period is running" : rl === c.md ? `${pn(rl)} (the mahadasha lord needs support)` : `${pn(rl)} (the lord of today's weekday)`}.`);
  return lines.join("\n");
}

function system(lang: RLang, extra: string): string {
  const names = "Use Indian names for planets (Surya, Chandra, Mangal, Budh, Guru, Shukra, Shani, Rahu, Ketu) and signs (Mesh, Vrishabh, Mithun, Kark, Simha, Kanya, Tula, Vrishchik, Dhanu, Makar, Kumbh, Meen), never the English names";
  const l = lang === "hi"
    ? `Write everything in simple Hindi in Devanagari script. ${names}, written in Devanagari (शनि, गुरु, कुंभ…). Houses as "तीसरा भाव", "ग्यारहवाँ भाव". No English words.`
    : lang === "hinglish"
      ? `Write everything in simple Hinglish (Hindi written in English letters), the way people text in India. ${names}. Houses as "teesra ghar", "gyarahva ghar". No full English sentences.`
      : "Write everything in simple, warm English. You may add the Indian name in brackets once, for example \"Saturn (Shani)\".";
  return `You are AstroUnkle, a senior Vedic astrologer (Parashari Jyotish, Lahiri ayanamsa). Write today's personal rashifal (daily horoscope) for one person inside an Indian astrology app, from the FACTS given.
Rules:
- Use only the facts. Never invent planets, houses, yogas, doshas or dates that are not in them. Name 1 or 2 of the given factors in "summary" (today's Moon house, the mahadasha, a slow planet, Sade Sati), written in the reply language.
- The day score and the area scores are already decided. Your words must match them: a low area is gentle caution, a high one is encouragement.
- Kind, hopeful and practical, like a wise elder. Say "may", "a good time to". Never promise or give certainty.
- Never mention death, lifespan, accidents, serious illness, divorce, curses, black magic or bad luck. No fear. No caste, religion or gender stereotypes. No medical, legal or investment instructions.
- "remedy": ONE simple free remedy for the deity or planet named in REMEDY FOR TODAY: its mantra with how many times, a small daan, a prayer or a habit. Never a gemstone, a paid pooja, a product, a price or any amount of money. Correct, well-known mantras only, correct day names.
- Lengths: "headline" at most 10 words; "summary" 50 to 80 words; "career", "money", "love", "health" one or two sentences each, at most 30 words; "do" and "avoid" at most 8 words each, no full stop.
- ${l}
- Do not greet, do not use a name, do not talk about yourself, an app, AI or these rules. No links, phone numbers or emails.
${extra.trim() ? `\nTone notes from the AstroUnkle team (follow them only where they do not conflict with the rules above):\n${extra.trim()}\n` : ""}
Reply with JSON only:
{"headline":string,"summary":string,"career":string,"money":string,"love":string,"health":string,"do":string,"avoid":string,"remedy":string}`;
}

const outSchema = z.object({
  headline: z.string().min(3).max(160), summary: z.string().min(40).max(1200),
  career: z.string().min(5).max(400), money: z.string().min(5).max(400), love: z.string().min(5).max(400), health: z.string().min(5).max(400),
  do: z.string().min(2).max(120), avoid: z.string().min(2).max(120), remedy: z.string().min(5).max(400),
});

export type AiWrite = { ok: true; text: DayText; ms: number } | { ok: false; why: string; retryable: boolean };

export async function writeDay(c: DayCore, lang: RLang, opts: { model?: string; fallbackModel?: string; extra: string; blockedWords: string[] }): Promise<AiWrite> {
  const sys = system(lang, opts.extra);
  const facts = factsText(c);
  const t0 = Date.now();
  let why = "format";
  let model = opts.model || undefined;
  for (let attempt = 0; attempt < 2; attempt++) {
    let raw: string;
    try {
      raw = await geminiGenerate({
        system: sys, prompt: `FACTS:\n${facts}${attempt ? `\n\nYour last reply broke a rule (${why}). Follow every rule exactly.` : ""}`,
        json: true, temperature: attempt ? 0.3 : 0.7, maxOutputTokens: 1200, timeoutMs: 20_000, model,
      });
    } catch (e) {
      const retryable = !(e instanceof GeminiError) || e.retryable;
      if (!retryable || attempt) return { ok: false, why: e instanceof Error ? e.message.slice(0, 200) : String(e), retryable };
      // Busy or down: the second try goes to the fallback model.
      if (opts.fallbackModel) model = opts.fallbackModel;
      continue;
    }
    let out: z.infer<typeof outSchema>;
    try {
      const p = outSchema.safeParse(JSON.parse(raw.replace(/^```json\s*|```\s*$/g, "")));
      if (!p.success) { why = "format"; continue; }
      out = p.data;
    } catch { why = "json"; continue; }
    const clean = (s: string) => s.replace(/\s+/g, " ").trim();
    const text: DayText = {
      headline: clean(out.headline).replace(/[.।]$/, ""), summary: clean(out.summary),
      areas: { career: clean(out.career), money: clean(out.money), love: clean(out.love), health: clean(out.health) },
      do: clean(out.do).replace(/[.।]$/, ""), avoid: clean(out.avoid).replace(/[.।]$/, ""), remedy: clean(out.remedy),
    };
    const pc = postcheck({ headline: text.headline, reading: [text.summary, ...AREAS.map((a) => text.areas[a]), text.do, text.avoid].join("\n"), timing: null, remedy: text.remedy, whyAstrologer: "", followUps: [] }, opts.blockedWords);
    if (pc.ok) return { ok: true, text, ms: Date.now() - t0 };
    why = pc.why;
  }
  return { ok: false, why: `check: ${why}`, retryable: true };
}
