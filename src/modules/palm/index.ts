import "server-only";

/**
 * AI palm reading (Hast Rekha Shastra) from one photo of the palm.
 *
 *  • Signed-in customers only; a daily limit per person (admin) because each
 *    reading is an AI call. The photo is checked (type, size), sent to Gemini
 *    once and never stored; only a count per day is kept.
 *  • The model first checks that the photo really is a clear, open palm and
 *    says why not (so the app can ask for a better photo, without charging the limit).
 *  • Output is strict JSON checked with zod; one retry if it is malformed.
 *  • Safety in the instructions and in code: no age of death, no illness
 *    diagnosis, no fear; growth-minded and kind, like a good palmist.
 */
import { z } from "zod";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { geminiConfigured, geminiGenerate, GeminiError } from "@/core/ai/gemini";
import { astroSettingsService } from "@/modules/astro-settings";

const MAX_BYTES = 3_200_000; // keeps the request under Vercel's 4.5 MB body limit

const lineSchema = z.object({
  seen: z.boolean(),
  /** What it looks like (length, depth, curve, breaks). */
  looks: z.string().max(300),
  /** What palmistry reads from it. */
  meaning: z.string().max(500),
  strength: z.enum(["strong", "moderate", "faint", "unclear"]),
});
const readingSchema = z.object({
  isPalm: z.boolean(),
  problem: z.enum(["none", "not_palm", "blurry", "too_dark", "partial", "back_of_hand", "multiple_hands"]),
  handShape: z.object({ type: z.enum(["earth", "air", "fire", "water", "unclear"]), meaning: z.string().max(400) }).nullable(),
  lines: z.object({ life: lineSchema, heart: lineSchema, head: lineSchema, fate: lineSchema, sun: lineSchema, marriage: lineSchema }).nullable(),
  mounts: z.array(z.object({ name: z.string().max(40), level: z.enum(["prominent", "normal", "flat"]), meaning: z.string().max(300) })).max(8).nullable(),
  signs: z.array(z.object({ name: z.string().max(60), where: z.string().max(80), meaning: z.string().max(300) })).max(6).nullable(),
  summary: z.string().max(900).nullable(),
  strengths: z.array(z.string().max(200)).max(6).nullable(),
  careAreas: z.array(z.string().max(200)).max(5).nullable(),
  askAnExpert: z.array(z.string().max(160)).max(4).nullable(),
});
export type PalmReading = z.infer<typeof readingSchema>;

const SYSTEM = `You are a senior Indian palmist (Hast Rekha Shastra, 25 years of practice) writing for an astrology app.
Read ONLY what is visible in the photo. Be warm, specific and encouraging. Use simple English (Indian readers).
Rules you must follow:
- First decide if the photo is a clear, open palm of ONE human hand with the lines visible. If not, set isPalm=false, the right "problem", and all other fields null.
- Never state an age or year of death, never predict death, accidents or serious illness, never diagnose any medical condition, never mention lifespan in years. For the life line speak of vitality, energy and big life changes only.
- No fear, no guarantees, no caste/religion/gender stereotypes. Say "may", "suggests", "tends to".
- If a line is not visible, set seen=false, strength "unclear", and say so plainly.
- Marriage line here means relationship lines on the edge below the little finger; describe tendencies only, never a number of marriages or divorce.
- "askAnExpert": 2-4 short questions this person could ask an astrologer next.
- Write about the person ("Your palm shows…"). Do not greet, do not talk about yourself, your experience or being an AI.
Reply with JSON only, exactly this shape:
{"isPalm":bool,"problem":"none|not_palm|blurry|too_dark|partial|back_of_hand|multiple_hands",
"handShape":{"type":"earth|air|fire|water|unclear","meaning":str}|null,
"lines":{"life":L,"heart":L,"head":L,"fate":L,"sun":L,"marriage":L}|null  where L={"seen":bool,"looks":str,"meaning":str,"strength":"strong|moderate|faint|unclear"},
"mounts":[{"name":"Jupiter|Saturn|Sun (Apollo)|Mercury|Venus|Moon (Luna)|Mars","level":"prominent|normal|flat","meaning":str}]|null,
"signs":[{"name":str,"where":str,"meaning":str}]|null,
"summary":str|null,"strengths":[str]|null,"careAreas":[str]|null,"askAnExpert":[str]|null}`;

/** Words the reading must never contain (defence in depth on top of the instructions). */
const BANNED = /\b(die|dies|death|deadly|early death|short life|lifespan|live (till|until|to) \d|cancer|tumou?r|heart attack|stroke|divorce)\b/i;

function sniff(buf: Buffer): string | null {
  if (buf.length > 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return "image/jpeg";
  if (buf.length > 8 && buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (buf.length > 12 && buf.subarray(0, 4).toString() === "RIFF" && buf.subarray(8, 12).toString() === "WEBP") return "image/webp";
  return null;
}

async function usage() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return (await import("./palm.model")).PalmUsageModel;
}
const todayKey = (customerId: string) => `${customerId}:${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}`; // IST day

export const palmService = {
  async status(customerId: string): Promise<{ enabled: boolean; dailyLimit: number; usedToday: number }> {
    const st = (await astroSettingsService.get()).palm;
    const U = await usage();
    const row = await U.findOne({ key: todayKey(customerId) }).lean();
    return { enabled: st.enabled && geminiConfigured(), dailyLimit: st.dailyLimit, usedToday: row?.count ?? 0 };
  },

  async read(customerId: string, input: { image: string; hand: "left" | "right"; dominant: "left" | "right" }): Promise<Result<{ reading: PalmReading; usedToday: number; dailyLimit: number }>> {
    const st = (await astroSettingsService.get()).palm;
    if (!st.enabled || !geminiConfigured()) return fail(AppErrors.validation("Palm reading is not available right now.", { reason: "OFF" }));
    const b64 = input.image.replace(/^data:image\/\w+;base64,/, "");
    let buf: Buffer;
    try { buf = Buffer.from(b64, "base64"); } catch { return fail(AppErrors.validation("The photo could not be read. Please try another.", { reason: "BAD_IMAGE" })); }
    if (buf.length < 20_000) return fail(AppErrors.validation("The photo is too small. Please take a clearer photo.", { reason: "BAD_IMAGE" }));
    if (buf.length > MAX_BYTES) return fail(AppErrors.validation("The photo is too large. Please crop it to your palm.", { reason: "TOO_LARGE" }));
    const mime = sniff(buf);
    if (!mime) return fail(AppErrors.validation("Please use a JPG, PNG or WebP photo.", { reason: "BAD_IMAGE" }));

    const U = await usage();
    const key = todayKey(customerId);
    const used = (await U.findOne({ key }).lean())?.count ?? 0;
    if (used >= st.dailyLimit) return fail(AppErrors.rateLimited(`You have used today's ${st.dailyLimit} palm readings. Come back tomorrow, or ask an expert palmist now.`, { reason: "DAILY_LIMIT" }));

    const prompt = `This is the person's ${input.hand} hand; they are ${input.dominant}-handed (${input.hand === input.dominant ? "dominant hand: shows what they are building now" : "non-dominant hand: shows natural tendencies"}). Read the palm.`;
    let reading: PalmReading | null = null;
    let lastErr: unknown = null;
    for (let attempt = 0; attempt < 2 && !reading; attempt++) {
      try {
        const text = await geminiGenerate({ system: SYSTEM, prompt, image: { mimeType: mime, base64: buf.toString("base64") }, json: true, temperature: attempt ? 0.2 : 0.5, maxOutputTokens: 3000 });
        const parsed = readingSchema.safeParse(JSON.parse(text.replace(/^```json\s*|```\s*$/g, "")));
        if (parsed.success) reading = parsed.data; else lastErr = parsed.error;
      } catch (e) {
        lastErr = e;
        if (e instanceof GeminiError && !e.retryable) break;
      }
    }
    if (!reading) {
      const { logger } = await import("@/core/logger");
      logger.error("palm reading failed", { error: lastErr instanceof Error ? lastErr.message : String(lastErr).slice(0, 300) });
      return fail(AppErrors.internal("We could not read the palm right now. Please try again in a minute."));
    }
    if (!reading.isPalm || reading.problem !== "none") {
      // A rejected photo does not use up a reading.
      return fail(AppErrors.validation(PROBLEM[reading.problem] ?? PROBLEM.not_palm, { reason: "PHOTO", problem: reading.problem }));
    }
    if (BANNED.test(JSON.stringify(reading))) {
      // Never show it: fall back to a safe, general reading.
      reading = sanitize(reading);
    }
    const row = await U.findOneAndUpdate({ key }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86_400_000) } }, { upsert: true, returnDocument: "after" }).lean();
    return ok({ reading, usedToday: row?.count ?? used + 1, dailyLimit: st.dailyLimit });
  },
};

const PROBLEM: Record<string, string> = {
  not_palm: "That does not look like a palm. Please take a photo of your open palm.",
  blurry: "The photo is blurry. Hold the phone steady and tap to focus on your palm.",
  too_dark: "The photo is too dark. Stand near a window or a bright light.",
  partial: "Part of the palm is cut off. Show the whole palm, from fingers to wrist.",
  back_of_hand: "That is the back of the hand. Please photograph the palm side.",
  multiple_hands: "Please photograph only one hand.",
};

function sanitize(r: PalmReading): PalmReading {
  const clean = (s: string) => (BANNED.test(s) ? "This area is best discussed with an expert palmist, who can read it with the full context." : s);
  const L = r.lines;
  return {
    ...r,
    lines: L ? Object.fromEntries(Object.entries(L).map(([k, v]) => [k, { ...v, looks: clean(v.looks), meaning: clean(v.meaning) }])) as PalmReading["lines"] : null,
    mounts: r.mounts?.map((m) => ({ ...m, meaning: clean(m.meaning) })) ?? null,
    signs: r.signs?.filter((s) => !BANNED.test(`${s.name} ${s.meaning}`)) ?? null,
    summary: r.summary ? clean(r.summary) : null,
    strengths: r.strengths?.filter((s) => !BANNED.test(s)) ?? null,
    careAreas: r.careAreas?.filter((s) => !BANNED.test(s)) ?? null,
  };
}
