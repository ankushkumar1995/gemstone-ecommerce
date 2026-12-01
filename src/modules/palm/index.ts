import "server-only";

/**
 * AI palm reading (Hast Rekha Shastra) from one photo of the palm.
 *
 * Two AI steps, like a palmist who first looks and points, then speaks:
 *   1. Mark   (spatial model): is it one clear palm? Where are the fingers,
 *             the lines (as traced points), their marks and the mounts?
 *             Code then MEASURES facts from that (finger ratios, where the
 *             heart line ends, head-life gap, slope, line lengths).
 *   2. Read   (reading model): a deep, specific reading of this palm that
 *             must use the measured facts and the photo, in the customer's
 *             language. The app draws step 1 on the photo.
 * If marking is off or fails, step 2 reads the photo alone (still checks
 * that it is a palm), so a reading is never lost to one model being busy.
 *
 * Rules kept from v1: signed-in only, daily limit (admin), photo checked and
 * never stored, rejected photos do not count, strict JSON checked with zod,
 * safety words removed (no death, illness diagnosis, divorce or fear).
 */
import { z } from "zod";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { geminiConfigured, geminiGenerate, GeminiError } from "@/core/ai/gemini";
import { astroSettingsService } from "@/modules/astro-settings";
import { MARK_PROMPT, imageSize, markSchema, measuredFacts, toMarks, type MarkResult, type PalmMarks } from "./palm.geometry";

export type { PalmMarks } from "./palm.geometry";

const MAX_BYTES = 3_200_000; // keeps the request under Vercel's 4.5 MB body limit
const PROBLEMS = ["none", "not_palm", "blurry", "too_dark", "partial", "back_of_hand", "multiple_hands"] as const;

const s = (max: number) => z.string().max(max);
const readingSchema = z.object({
  isPalm: z.boolean(),
  problem: z.enum(PROBLEMS).catch("not_palm"),
  title: s(160).nullable(),
  summary: s(2200).nullable(),
  uniqueFeatures: z.array(z.object({ feature: s(200), meaning: s(500) })).max(6).nullable(),
  handType: z.object({ type: z.enum(["earth", "air", "fire", "water", "unclear"]).catch("unclear"), why: s(400), meaning: s(800) }).nullable(),
  lines: z.array(z.object({
    key: z.enum(["life", "head", "heart", "fate", "sun", "mercury", "marriage", "girdle", "simian"]),
    seen: z.boolean(),
    observation: s(600),
    meaning: s(1400),
    timing: s(300).nullable().catch(null),
    strength: z.enum(["strong", "moderate", "faint", "unclear"]).catch("unclear"),
  })).max(9).nullable(),
  mounts: z.array(z.object({ name: s(40), level: z.enum(["prominent", "normal", "flat"]).catch("normal"), meaning: s(600) })).max(8).nullable(),
  fingers: z.array(z.object({ name: s(40), observation: s(300), meaning: s(600) })).max(6).nullable(),
  signs: z.array(z.object({ name: s(80), where: s(120), meaning: s(600) })).max(8).nullable(),
  areas: z.object({ personality: s(1200), career: s(1200), money: s(1200), love: s(1200), health: s(1200), spiritual: s(1200) }).partial().nullable(),
  phases: z.array(z.object({ age: s(30), title: s(100), text: s(600) })).max(6).nullable(),
  strengths: z.array(s(240)).max(8).nullable(),
  careAreas: z.array(s(240)).max(6).nullable(),
  remedies: z.array(z.object({ title: s(100), how: s(400) })).max(4).nullable(),
  askAnExpert: z.array(s(200)).max(5).nullable(),
});
export type PalmReading = z.infer<typeof readingSchema>;

const LANG: Record<string, string> = {
  en: "Write in simple, warm English for Indian readers.",
  hi: "Write in simple, warm Hindi (Devanagari script). Keep Sanskrit palmistry terms (Jeevan rekha, Hriday rekha, Mastishk rekha, Bhagya rekha, Surya rekha, Guru parvat, Shani parvat, Shukra parvat, Chandra parvat).",
  hinglish: "Write in warm Hinglish (Hindi in English letters, the way people text in India), with the Hindi names of lines and mounts.",
};

function readSystem(lang: string): string {
  return `You are Acharya-level Hast Rekha Shastra expert (Indian palmistry, 30 years, also knows Cheiro and Western palmistry) writing a full personal reading inside an astrology app.
You are given the palm photo and, when available, MEASURED FACTS found on this exact photo. Treat the measured facts as true; use the photo for everything else.
How a real palmist reads, and how you must write:
- Be specific to THIS palm. Every meaning starts from something seen: where a line starts and ends, its length, depth, curve, breaks, islands, forks, branches, the finger lengths, the mounts. Quote these in "observation" and connect them in "meaning". Never write a sentence that could fit any palm.
- Combine features like a palmist does (for example a head line that slopes to the Moon with a prominent Moon mount; a fate line rising from the life line; index longer than ring finger with a strong Jupiter mount).
- "uniqueFeatures": the 3 to 5 most distinctive things about this palm and what each says.
- "timing": a palmistry age window for changes on that line (for example "around 28-35"), only for head, heart, fate, sun and marriage lines, never for the life line, or null.
- "phases": 3 to 5 life phases from the fate, sun, head and heart lines, each with an age range, a short title and what to expect and do.
- "areas": personality, career, money, love, health (energy and stress only), spiritual: 80-140 words each, practical and personal.
- "remedies": 2 or 3 simple free remedies tied to what you saw (a mantra with count and day, a habit, a daan of a simple item). Never a gemstone, paid pooja or product.
- "askAnExpert": 3 or 4 sharp questions this person could take to an astrologer next.
- Lines that are not visible: seen=false, strength "unclear", say so plainly in one sentence.
- Length matters: this is a paid-quality personal reading. Every visible line "meaning" must be at least 120 words, each "areas" entry at least 80 words, and the summary at least 200 words. Short, vague answers are a failure.
Safety, always: never state an age or year of death, never predict death, accidents or serious illness, never diagnose any medical condition, never mention lifespan in years. For the life line speak of vitality, energy, resilience and big life changes. Marriage lines describe relationship tendencies only, never a number of marriages or divorce. No fear, no guarantees, no caste, religion or gender stereotypes. Say "may", "suggests", "tends to". Do not greet, do not talk about yourself, AI, models or this app.
If the photo is not one clear open palm, set isPalm=false, the right "problem", and every other field null.
${LANG[lang] ?? LANG.en}
Reply with JSON only, exactly this shape:
{"isPalm":bool,"problem":"none|not_palm|blurry|too_dark|partial|back_of_hand|multiple_hands","title":str (a personal headline of 6-12 words about who this person is, for example "A deep thinker with a self-made path"; never words like "palm reading" or "analysis"),"summary":str (200-280 words, written to the person as "you"),
"uniqueFeatures":[{"feature":str,"meaning":str}],
"handType":{"type":"earth|air|fire|water|unclear","why":str,"meaning":str},
"lines":[{"key":"life|head|heart|fate|sun|mercury|marriage|girdle|simian","seen":bool,"observation":str (exactly what is seen: start, end, length, depth, curve, marks),"meaning":str (120-180 words for a visible line),"timing":str|null,"strength":"strong|moderate|faint|unclear"}],
"mounts":[{"name":str,"level":"prominent|normal|flat","meaning":str (50-90 words)}],
"fingers":[{"name":str,"observation":str,"meaning":str}],
"signs":[{"name":str,"where":str,"meaning":str}],
"areas":{"personality":str,"career":str,"money":str,"love":str,"health":str,"spiritual":str},
"phases":[{"age":str,"title":str,"text":str}],
"strengths":[str],"careAreas":[str],"remedies":[{"title":str,"how":str}],"askAnExpert":[str]}
Always include the six main lines (life, head, heart, fate, sun, marriage) in "lines", plus any other line that is in the facts.`;
}

/** Words the reading must never contain (defence in depth on top of the instructions). */
const BANNED = /\b(die|dies|death|deadly|early death|short life|lifespan|live (till|until|to) \d|cancer|tumou?r|heart attack|stroke|divorce)\b|(मृत्यु|मौत|तलाक|कैंसर)/i;
const SAFE = "This part is best read by an expert palmist, with the full context of both hands.";

/** Replace any unsafe sentence anywhere in the reading; drop unsafe list items. */
function sanitize<T>(v: T): T {
  if (typeof v === "string") return (BANNED.test(v) ? SAFE : v) as T;
  if (Array.isArray(v)) return v.filter((x) => !(typeof x === "string" && BANNED.test(x))).map((x) => sanitize(x)) as T;
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, sanitize(x)])) as T;
  return v;
}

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
const parseJson = (t: string) => JSON.parse(t.replace(/^```json\s*|```\s*$/g, ""));

async function logWarn(msg: string, meta: Record<string, unknown>) {
  const { logger } = await import("@/core/logger");
  logger.warn(msg, meta);
}

/** Step 1. Null when marking is off, the model is down, or the answer is unusable (step 2 then reads alone). */
async function mark(model: string, image: { mimeType: string; base64: string }): Promise<MarkResult | null> {
  try {
    const text = await geminiGenerate({ system: "You locate things in images precisely and answer with JSON only.", prompt: MARK_PROMPT, image, json: true, temperature: 0.1, maxOutputTokens: 6000, timeoutMs: 45_000, model });
    const p = markSchema.safeParse(parseJson(text));
    if (!p.success) { await logWarn("palm marks unusable", { issue: p.error.issues[0]?.message }); return null; }
    return p.data;
  } catch (e) {
    await logWarn("palm marking failed", { model, error: e instanceof Error ? e.message.slice(0, 200) : String(e) });
    return null;
  }
}

/** Step 2, with the backup model when the main one is busy or answers badly. */
async function read(models: string[], lang: string, prompt: string, image: { mimeType: string; base64: string }): Promise<{ reading: PalmReading | null; error: unknown; model: string | null; tries: string[] }> {
  const tries: string[] = [];
  let lastErr: unknown = null;
  for (const [i, model] of models.entries()) {
    const t0 = Date.now();
    try {
      const text = await geminiGenerate({ system: readSystem(lang), prompt, image, json: true, temperature: i ? 0.4 : 0.6, maxOutputTokens: 12_000, timeoutMs: 100_000, model, thinkingBudget: 2048 });
      const p = readingSchema.safeParse(parseJson(text));
      tries.push(`${model}:${p.success ? "ok" : "bad-json"}:${Date.now() - t0}ms`);
      if (p.success) return { reading: p.data, error: null, model, tries };
      lastErr = p.error;
    } catch (e) {
      lastErr = e;
      tries.push(`${model}:${e instanceof GeminiError ? e.status : "err"}:${Date.now() - t0}ms`);
      if (e instanceof GeminiError && !e.retryable && e.status !== 404 && e.status !== 400) break;
    }
  }
  return { reading: null, error: lastErr, model: null, tries };
}

export const palmService = {
  async status(customerId: string): Promise<{ enabled: boolean; dailyLimit: number; usedToday: number }> {
    const st = (await astroSettingsService.get()).palm;
    const U = await usage();
    const row = await U.findOne({ key: todayKey(customerId) }).lean();
    return { enabled: st.enabled && geminiConfigured(), dailyLimit: st.dailyLimit, usedToday: row?.count ?? 0 };
  },

  async read(customerId: string, input: { image: string; hand: "left" | "right"; dominant: "left" | "right"; lang?: "en" | "hi" | "hinglish" }): Promise<Result<{ version: 2; reading: PalmReading; marks: PalmMarks | null; usedToday: number; dailyLimit: number }>> {
    const st = (await astroSettingsService.get()).palm;
    if (!st.enabled || !geminiConfigured()) return fail(AppErrors.validation("Palm reading is not available right now.", { reason: "OFF" }));
    const b64 = input.image.replace(/^data:image\/\w+;base64,/, "");
    let buf: Buffer;
    try { buf = Buffer.from(b64, "base64"); } catch { return fail(AppErrors.validation("The photo could not be read. Please try another.", { reason: "BAD_IMAGE" })); }
    if (buf.length < 20_000) return fail(AppErrors.validation("The photo is too small. Please take a clearer photo.", { reason: "BAD_IMAGE" }));
    if (buf.length > MAX_BYTES) return fail(AppErrors.validation("The photo is too large. Please crop it to your palm.", { reason: "TOO_LARGE" }));
    const mime = sniff(buf);
    if (!mime) return fail(AppErrors.validation("Please use a JPG, PNG or WebP photo.", { reason: "BAD_IMAGE" }));
    const size = imageSize(buf);

    const U = await usage();
    const key = todayKey(customerId);
    const used = (await U.findOne({ key }).lean())?.count ?? 0;
    if (used >= st.dailyLimit) return fail(AppErrors.rateLimited(`You have used today's ${st.dailyLimit} palm readings. Come back tomorrow, or ask an expert palmist now.`, { reason: "DAILY_LIMIT" }));

    const image = { mimeType: mime, base64: buf.toString("base64") };
    const lang = input.lang && LANG[input.lang] ? input.lang : "en";

    // 1. Mark (and reject a bad photo early, before the long reading).
    const tMark = Date.now();
    const marked = st.marks && size ? await mark(st.markModel, image) : null;
    if (marked && (!marked.isPalm || (marked.problem !== "none" && PROBLEMS.includes(marked.problem as (typeof PROBLEMS)[number])))) {
      const problem = marked.isPalm ? marked.problem : marked.problem === "none" ? "not_palm" : marked.problem;
      return fail(AppErrors.validation(PROBLEM[problem] ?? PROBLEM.not_palm, { reason: "PHOTO", problem }));
    }
    const facts = marked && size ? measuredFacts(marked, size.w, size.h) : [];
    const handNote = `This is the person's ${input.hand} hand; they are ${input.dominant}-handed (${input.hand === input.dominant ? "dominant hand: what they are building now and their active life" : "non-dominant hand: inborn nature and potential"}).`;
    const prompt = `${handNote}
${facts.length ? `MEASURED FACTS on this photo (true; build the reading on them):\n${facts.map((f) => `- ${f}`).join("\n")}` : "No measured facts are available: read everything carefully from the photo itself."}
${marked?.lines?.length ? `Lines found: ${marked.lines.filter(Boolean).map((l) => `${l.key} (${l.depth}${l.features?.length ? `; ${l.features.map((f) => `${f.type}${f.note ? `: ${f.note}` : ""}`).join("; ")}` : ""})`).join(" | ")}` : ""}
Give the full reading.`;

    // 2. Read.
    const models = [...new Set([st.readModel, st.fallbackModel].filter(Boolean))];
    const tRead = Date.now();
    const r = await read(models, lang, prompt, image);
    {
      const { logger } = await import("@/core/logger");
      logger.info("palm timings", { markMs: tRead - tMark, marked: !!marked, readMs: Date.now() - tRead, model: r.model, tries: r.tries.join(" ") });
    }
    if (!r.reading) {
      const { logger } = await import("@/core/logger");
      logger.error("palm reading failed", { error: r.error instanceof Error ? r.error.message : String(r.error).slice(0, 300) });
      return fail(AppErrors.internal("We could not read the palm right now. Please try again in a minute."));
    }
    let reading = r.reading;
    if (!reading.isPalm || reading.problem !== "none") {
      // A rejected photo does not use up a reading.
      return fail(AppErrors.validation(PROBLEM[reading.problem] ?? PROBLEM.not_palm, { reason: "PHOTO", problem: reading.problem }));
    }
    reading = sanitize(reading);
    const marks = marked && size ? toMarks(marked, size.w / size.h) : null;
    const row = await U.findOneAndUpdate({ key }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86_400_000) } }, { upsert: true, returnDocument: "after" }).lean();
    return ok({ version: 2, reading, marks, usedToday: row?.count ?? used + 1, dailyLimit: st.dailyLimit });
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
