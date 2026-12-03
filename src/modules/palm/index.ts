import "server-only";

/**
 * AI palm reading (Hast Rekha Shastra) from one photo of the palm, made in
 * the background so no phone request has to stay open for a minute.
 *
 *   start   checks the photo and the daily limit, creates a job, returns its
 *           id at once; the work runs after the response (Next `after`).
 *   run     1. Mark (spatial model, ≤ 25 s): one clear palm? Fingers, lines
 *              as traced points, marks on them, mounts. Code then MEASURES
 *              facts (finger ratios, heart line end, head-life gap, slope,
 *              line lengths). A bad photo stops here and does not count.
 *           2. Read in 4 parts AT THE SAME TIME (overview, lines, life areas,
 *              details), each from the photo + measured facts. Each part has
 *              its own time limit and falls back to the backup model, and is
 *              saved the moment it is ready, so the app fills in as it goes.
 *   get     what is ready so far (the app polls it).
 * The photo lives only in memory for the job and is never stored. Rejected
 * or failed readings do not count against the limit.
 */
import { z } from "zod";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { geminiConfigured, geminiGenerate, GeminiError } from "@/core/ai/gemini";
import { astroSettingsService } from "@/modules/astro-settings";
import { MARK_PROMPT, imageSize, markSchema, measuredFacts, toMarks, type MarkResult, type PalmMarks } from "./palm.geometry";
import type { PalmJobDoc, PalmJobStatus } from "./palm.job.model";

export type { PalmMarks } from "./palm.geometry";

const MAX_BYTES = 3_200_000; // keeps the request under Vercel's 4.5 MB body limit
const PROBLEMS = ["none", "not_palm", "blurry", "too_dark", "partial", "back_of_hand", "multiple_hands"] as const;
const MARK_MS = 20_000;
const PART_MS = 40_000;
const BACKUP_MS = 40_000;

/* ---------------- reading parts ---------------- */

const s = (max: number) => z.string().max(max);
/** A list where a broken item is dropped instead of failing the whole part. */
const list = <T extends z.ZodTypeAny>(item: T, max: number) => z.array(item.nullable().catch(null)).max(max * 2).transform((xs) => xs.filter((x): x is z.infer<T> => x !== null).slice(0, max)).nullable().catch(null);
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullable().catch(null);

const LINE = z.object({
  key: z.enum(["life", "head", "heart", "fate", "sun", "mercury", "marriage", "girdle", "simian"]),
  seen: z.boolean().catch(true),
  observation: s(700).catch(""),
  meaning: s(1600),
  timing: s(300).nullable().catch(null),
  strength: z.enum(["strong", "moderate", "faint", "unclear"]).catch("unclear"),
});

const PARTS = {
  overview: {
    tokens: 3500,
    schema: z.object({
      isPalm: z.boolean().catch(true),
      problem: z.enum(PROBLEMS).catch("none"),
      title: opt(s(160)),
      summary: opt(s(2400)),
      uniqueFeatures: list(z.object({ feature: s(200), meaning: s(600) }), 6),
      handType: opt(z.object({ type: z.enum(["earth", "air", "fire", "water", "unclear"]).catch("unclear"), why: s(500).catch(""), meaning: s(900) })),
    }),
    task: `YOUR PART: the overview.
- First check the photo strictly. isPalm=false with problem "multiple_hands" if MORE THAN ONE hand is visible, even partly or overlapping; "back_of_hand" if the nails or knuckles face the camera; "partial" if the palm is cut off; "blurry" or "too_dark" if the creases cannot be seen; "not_palm" for anything else. Then every other field null. Only one clear open palm gets isPalm=true.
- "title": a personal headline of 6-12 words about who this person is (for example "A deep thinker with a self-made path"); never words like "palm reading" or "analysis".
- "summary": 200-280 words to the person as "you", combining the strongest features into one picture of their nature, strengths and direction.
- "uniqueFeatures": the 3 to 5 most distinctive things on this palm and what each says (40-80 words each).
- "handType": elemental hand type from palm shape and finger length, "why" from what is seen, "meaning" 60-100 words.`,
    shape: `{"isPalm":bool,"problem":"none|not_palm|blurry|too_dark|partial|back_of_hand|multiple_hands","title":str,"summary":str,"uniqueFeatures":[{"feature":str,"meaning":str}],"handType":{"type":"earth|air|fire|water|unclear","why":str,"meaning":str}}`,
  },
  lines: {
    tokens: 6000,
    schema: z.object({ lines: list(LINE, 9) }),
    task: `YOUR PART: every line, one by one.
- Always include life, head, heart, fate, sun and marriage, plus any other line in the facts (mercury, girdle, simian).
- "observation": exactly what is seen on this palm: where it starts and ends, length, depth, curve, breaks, islands, forks, branches.
- "meaning": at least 120 words for a visible line, built on that observation, combining it with the fingers and mounts where it fits.
- "timing": a palmistry age window for changes (for example "around 28-35") for head, heart, fate, sun and marriage lines only, never for the life line; else null.
- A line that is not visible: seen=false, strength "unclear", one plain sentence.`,
    shape: `{"lines":[{"key":"life|head|heart|fate|sun|mercury|marriage|girdle|simian","seen":bool,"observation":str,"meaning":str,"timing":str|null,"strength":"strong|moderate|faint|unclear"}]}`,
  },
  life: {
    tokens: 5000,
    schema: z.object({
      areas: opt(z.object({ personality: s(1400), career: s(1400), money: s(1400), love: s(1400), health: s(1400), spiritual: s(1400) }).partial()),
      phases: list(z.object({ age: s(30), title: s(100), text: s(700) }), 6),
    }),
    task: `YOUR PART: life areas and phases.
- "areas": personality, career, money, love (and marriage), health (energy and stress only, no illness), spiritual: 90-140 words each, practical, personal, each grounded in specific lines, fingers or mounts of this palm.
- "phases": 3 to 5 life phases from the fate, sun, head and heart lines, each with an age range, a short title and 50-80 words on what to expect and what to do.`,
    shape: `{"areas":{"personality":str,"career":str,"money":str,"love":str,"health":str,"spiritual":str},"phases":[{"age":str,"title":str,"text":str}]}`,
  },
  details: {
    tokens: 5000,
    schema: z.object({
      mounts: list(z.object({ name: s(40), level: z.enum(["prominent", "normal", "flat"]).catch("normal"), meaning: s(700) }), 8),
      fingers: list(z.object({ name: s(40), observation: s(300), meaning: s(700) }), 6),
      signs: list(z.object({ name: s(80), where: s(120), meaning: s(700) }), 8),
      strengths: list(s(260), 8),
      careAreas: list(s(260), 6),
      remedies: list(z.object({ title: s(100), how: s(450) }), 4),
      askAnExpert: list(s(220), 5),
    }),
    task: `YOUR PART: mounts, fingers, signs and guidance.
- "mounts": the 7 or 8 mounts with their level and 50-90 words each.
- "fingers": thumb and the four fingers: what is seen (length, shape) and 40-70 words on its meaning.
- "signs": special marks really present (cross, star, square, island, triangle, mystic cross, M sign...), where they are and what they mean; an empty list if none.
- "strengths": 4-6, "careAreas": 3-4, each one full sentence tied to this palm.
- "remedies": 2 or 3 simple free remedies tied to what you saw (a mantra with count and day, a habit, a daan of a simple item). Never a gemstone, paid pooja or product.
- "askAnExpert": 3 or 4 sharp questions to take to an astrologer next.`,
    shape: `{"mounts":[{"name":str,"level":"prominent|normal|flat","meaning":str}],"fingers":[{"name":str,"observation":str,"meaning":str}],"signs":[{"name":str,"where":str,"meaning":str}],"strengths":[str],"careAreas":[str],"remedies":[{"title":str,"how":str}],"askAnExpert":[str]}`,
  },
} as const;
type PartKey = keyof typeof PARTS;
const PART_KEYS = Object.keys(PARTS) as PartKey[];
type Parts = { [K in PartKey]?: z.infer<(typeof PARTS)[K]["schema"]> };
export type PalmReading = Omit<z.infer<typeof PARTS.overview.schema>, never> & Partial<z.infer<typeof PARTS.lines.schema> & z.infer<typeof PARTS.life.schema> & z.infer<typeof PARTS.details.schema>>;

const LANG: Record<string, string> = {
  en: "Write in simple, warm English for Indian readers.",
  hi: "Write in simple, warm Hindi (Devanagari script). Keep the Hindi palmistry terms (Jeevan rekha, Hriday rekha, Mastishk rekha, Bhagya rekha, Surya rekha, Guru parvat, Shani parvat, Shukra parvat, Chandra parvat).",
  hinglish: "Write in warm Hinglish (Hindi in English letters, the way people text in India), with the Hindi names of lines and mounts.",
};

function system(lang: string): string {
  return `You are an Acharya-level Hast Rekha Shastra expert (Indian palmistry, 30 years, also knows Cheiro and Western palmistry) writing a personal reading inside an astrology app. The reading is written in parts by several writers at once; you write ONLY the part you are asked for.
You get the palm photo and, when available, MEASURED FACTS found on this exact photo. Treat the measured facts as true; use the photo for everything else.
Be specific to THIS palm: every meaning starts from something seen (where a line starts and ends, its length, depth, curve, marks, the finger lengths, the mounts) and combines features like a real palmist. Never write a sentence that could fit any palm.
Safety, always: never state an age or year of death, never predict death, accidents or serious illness, never diagnose any medical condition, never mention lifespan in years. For the life line speak of vitality, energy, resilience and big life changes. Marriage lines describe relationship tendencies only, never a number of marriages or divorce. No fear, no guarantees, no caste, religion or gender stereotypes. Say "may", "suggests", "tends to". Do not greet, do not talk about yourself, AI, models or this app.
${LANG[lang] ?? LANG.en}
Reply with JSON only.`;
}

/** Words the reading must never contain (defence in depth on top of the instructions). */
const BANNED = /\b(die|dies|death|deadly|early death|short life|lifespan|live (till|until|to) \d|cancer|tumou?r|heart attack|stroke|divorce)\b|(मृत्यु|मौत|तलाक|कैंसर)/i;
const SAFE = "This part is best read by an expert palmist, with the full context of both hands.";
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

async function db() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const [{ PalmUsageModel }, { PalmJobModel }] = await Promise.all([import("./palm.model"), import("./palm.job.model")]);
  return { U: PalmUsageModel, J: PalmJobModel };
}
const todayKey = (customerId: string) => `${customerId}:${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}`; // IST day
const parseJson = (t: string) => JSON.parse(t.replace(/^```json\s*|```\s*$/g, ""));

/** The top-level keys each part answers with (to repair answers that leave out the outer object). */
const PART_TOP: Record<PartKey, string[]> = { overview: ["isPalm", "title", "summary"], lines: ["lines"], life: ["areas", "phases"], details: ["mounts", "fingers", "remedies"] };
const LINE_ALIAS: Record<string, string> = { apollo: "sun", health: "mercury", hepatica: "mercury", relationship: "marriage", affection: "marriage", union: "marriage", destiny: "fate", saturn: "fate", heartline: "heart" };
/**
 * Models sometimes answer a bare list for a one-key part, wrap the answer in
 * one more object, or name a line "life_line". Put it back in the expected shape.
 */
function repair(k: PartKey, raw: unknown): unknown {
  let v = raw;
  if (Array.isArray(v) && PART_TOP[k].length === 1) v = { [PART_TOP[k][0]]: v };
  if (v && typeof v === "object" && !Array.isArray(v) && !PART_TOP[k].some((x) => x in (v as object))) {
    const inner = Object.values(v as object).find((x) => x && typeof x === "object" && !Array.isArray(x) && PART_TOP[k].some((y) => y in (x as object)));
    if (inner) v = inner;
  }
  if (k === "lines" && v && typeof v === "object" && Array.isArray((v as { lines?: unknown }).lines)) {
    (v as { lines: { key?: unknown }[] }).lines = (v as { lines: { key?: unknown }[] }).lines.map((l) => {
      const key = String(l?.key ?? "").toLowerCase().replace(/[\s_-]*(line|lines|rekha)$/, "").replace(/[^a-z]/g, "");
      return { ...l, key: LINE_ALIAS[key] ?? key };
    });
  }
  return v;
}
async function log(level: "info" | "warn" | "error", msg: string, meta: Record<string, unknown>) {
  const { logger } = await import("@/core/logger");
  logger[level](msg, meta);
}

type Img = { mimeType: string; base64: string };

async function mark(model: string, image: Img): Promise<MarkResult | null> {
  try {
    const text = await geminiGenerate({ system: "You locate things in images precisely and answer with JSON only.", prompt: MARK_PROMPT, image, json: true, temperature: 0.1, maxOutputTokens: 6000, timeoutMs: MARK_MS, model });
    const p = markSchema.safeParse(parseJson(text));
    if (!p.success) { await log("warn", "palm marks unusable", { issue: p.error.issues[0]?.message }); return null; }
    return p.data;
  } catch (e) {
    await log("warn", "palm marking failed", { model, error: e instanceof Error ? e.message.slice(0, 200) : String(e) });
    return null;
  }
}

/**
 * One part. Google often answers "busy" (503) or "slow down" (429) for a
 * moment: each model is tried twice with a short wait, main model first,
 * then the backup, all inside one time budget so a reading never hangs.
 */
const PART_BUDGET_MS = 70_000;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function part<K extends PartKey>(k: K, ctx: { lang: string; facts: string; image: Img; models: [string, string] }): Promise<{ data: Parts[K] | null; tries: string }> {
  const P = PARTS[k];
  const tries: string[] = [];
  const start = Date.now();
  const plan = [...new Set(ctx.models)].flatMap((m) => [m, m]);
  for (const [n, model] of plan.entries()) {
    const left = PART_BUDGET_MS - (Date.now() - start);
    if (left < 8_000) break;
    const t0 = Date.now();
    try {
      const text = await geminiGenerate({
        system: system(ctx.lang), prompt: `${ctx.facts}\n\n${P.task}\nJSON shape:\n${P.shape}`, image: ctx.image, json: true,
        temperature: n % 2 ? 0.4 : 0.6, maxOutputTokens: P.tokens, timeoutMs: Math.min(n < 2 ? PART_MS : BACKUP_MS, left), model,
      });
      const p = P.schema.safeParse(repair(k, parseJson(text)));
      tries.push(`${model}:${p.success ? "ok" : "bad"}:${Date.now() - t0}`);
      if (p.success) return { data: p.data as Parts[K], tries: tries.join(" ") };
    } catch (e) {
      const status = e instanceof GeminiError ? e.status : 0;
      tries.push(`${model}:${status || "err"}:${Date.now() - t0}`);
      // A model id that does not exist or a bad request will not get better on retry.
      if ((status === 404 || status === 400) && n % 2 === 0) { plan.splice(n + 1, 1); continue; }
      if (status === 503 || status === 429) await sleep(1200 + Math.random() * 800);
    }
  }
  return { data: null, tries: tries.join(" ") };
}
const PROBLEM: Record<string, string> = {
  not_palm: "That does not look like a palm. Please take a photo of your open palm.",
  blurry: "The photo is blurry. Hold the phone steady and tap to focus on your palm.",
  too_dark: "The photo is too dark. Stand near a window or a bright light.",
  partial: "Part of the palm is cut off. Show the whole palm, from fingers to wrist.",
  back_of_hand: "That is the back of the hand. Please photograph the palm side.",
  multiple_hands: "Please photograph only one hand.",
};

export interface PalmJobView {
  id: string;
  status: PalmJobStatus;
  marks: PalmMarks | null;
  /** The reading so far (parts appear as they are written). */
  reading: Partial<PalmReading> | null;
  ready: PartKey[];
  error: { message: string; reason: string; problem?: string } | null;
  usedToday: number | null;
  dailyLimit: number;
  hand: "left" | "right";
}

function view(d: PalmJobDoc, dailyLimit: number, usedToday: number | null): PalmJobView {
  const parts = (d.parts ?? {}) as Parts;
  const ready = PART_KEYS.filter((k) => parts[k]);
  const merged = ready.length ? sanitize(Object.assign({}, ...ready.map((k) => parts[k]))) as Partial<PalmReading> : null;
  return { id: String(d._id), status: d.status, marks: (d.marks as PalmMarks | null) ?? null, reading: merged, ready, error: d.error, usedToday, dailyLimit, hand: d.hand };
}

export const palmService = {
  async status(customerId: string): Promise<{ enabled: boolean; dailyLimit: number; usedToday: number }> {
    const st = (await astroSettingsService.get()).palm;
    const { U } = await db();
    const row = await U.findOne({ key: todayKey(customerId) }).lean();
    return { enabled: st.enabled && geminiConfigured(), dailyLimit: st.dailyLimit, usedToday: row?.count ?? 0 };
  },

  /**
   * Checks and starts a reading. Returns the job and the work to run after the
   * response (the route hands it to `after`). A second tap while one is
   * running returns that same job.
   */
  async start(customerId: string, input: { image: string; hand: "left" | "right"; dominant: "left" | "right"; lang?: "en" | "hi" | "hinglish" }): Promise<Result<{ job: PalmJobView; work: (() => Promise<void>) | null }>> {
    const st = (await astroSettingsService.get()).palm;
    if (!st.enabled || !geminiConfigured()) return fail(AppErrors.validation("Palm reading is not available right now.", { reason: "OFF" }));
    const b64 = input.image.replace(/^data:image\/\w+;base64,/, "");
    let buf: Buffer;
    try { buf = Buffer.from(b64, "base64"); } catch { return fail(AppErrors.validation("The photo could not be read. Please try another.", { reason: "BAD_IMAGE" })); }
    if (buf.length < 20_000) return fail(AppErrors.validation("The photo is too small. Please take a clearer photo.", { reason: "BAD_IMAGE" }));
    if (buf.length > MAX_BYTES) return fail(AppErrors.validation("The photo is too large. Please crop it to your palm.", { reason: "TOO_LARGE" }));
    const mime = sniff(buf);
    if (!mime) return fail(AppErrors.validation("Please use a JPG, PNG or WebP photo.", { reason: "BAD_IMAGE" }));

    const { U, J } = await db();
    const running = await J.findOne({ customerId, status: { $in: ["marking", "reading"] }, createdAt: { $gte: new Date(Date.now() - 4 * 60_000) } }).sort({ createdAt: -1 }).lean<PalmJobDoc>();
    if (running) return ok({ job: view(running, st.dailyLimit, null), work: null });
    const used = (await U.findOne({ key: todayKey(customerId) }).lean())?.count ?? 0;
    if (used >= st.dailyLimit) return fail(AppErrors.rateLimited(`You have used today's ${st.dailyLimit} palm readings. Come back tomorrow, or ask an expert palmist now.`, { reason: "DAILY_LIMIT" }));

    const lang = input.lang && LANG[input.lang] ? input.lang : "en";
    const doc = await J.create({ customerId, status: "marking", hand: input.hand, lang, parts: {}, expiresAt: new Date(Date.now() + 6 * 3_600_000) });
    const id = String(doc._id);
    const image = { mimeType: mime, base64: buf.toString("base64") };
    const size = imageSize(buf);
    const work = () => this.run(id, customerId, { image, size, hand: input.hand, dominant: input.dominant, lang });
    return ok({ job: view(doc.toObject() as PalmJobDoc, st.dailyLimit, null), work });
  },

  /** The background work for one job. Never throws: every outcome is written to the job. */
  async run(id: string, customerId: string, x: { image: Img; size: { w: number; h: number } | null; hand: "left" | "right"; dominant: "left" | "right"; lang: string }): Promise<void> {
    const { U, J } = await db();
    const st = (await astroSettingsService.get()).palm;
    const t0 = Date.now();
    const set = (patch: Record<string, unknown>) => J.updateOne({ _id: id }, { $set: patch }).catch(() => undefined);
    try {
      // 1. Mark.
      const marked = st.marks && x.size ? await mark(st.markModel, x.image) : null;
      // A bad photo stops here (an unknown problem word from the model is ignored).
      const known = marked && marked.problem !== "none" && (PROBLEMS as readonly string[]).includes(marked.problem);
      if (marked && (!marked.isPalm || known)) {
        const problem = known ? marked.problem : "not_palm";
        await set({ status: "rejected", error: { message: PROBLEM[problem] ?? PROBLEM.not_palm, reason: "PHOTO", problem } });
        return;
      }
      const marks = marked && x.size ? toMarks(marked, x.size.w / x.size.h) : null;
      await set({ status: "reading", marks });
      const tMark = Date.now() - t0;

      // 2. Read, four parts at once.
      const facts = marked && x.size ? measuredFacts(marked, x.size.w, x.size.h) : [];
      const factText = `This is the person's ${x.hand} hand; they are ${x.dominant}-handed (${x.hand === x.dominant ? "dominant hand: what they are building now and their active life" : "non-dominant hand: inborn nature and potential"}).
${facts.length ? `MEASURED FACTS on this photo (true; build on them):\n${facts.map((f) => `- ${f}`).join("\n")}` : "No measured facts: read everything carefully from the photo itself."}
${marked?.lines?.length ? `Lines found: ${marked.lines.filter(Boolean).map((l) => `${l.key} (${l.depth}${l.features?.length ? `; ${l.features.map((f) => `${f.type}${f.note ? `: ${f.note}` : ""}`).join("; ")}` : ""})`).join(" | ")}` : ""}`;
      const models: [string, string] = [st.readModel, st.fallbackModel || st.readModel];
      const tries: Record<string, string> = {};
      let rejected = null as string | null;
      const runPart = async (k: PartKey) => {
        const r = await part(k, { lang: x.lang, facts: factText, image: x.image, models });
        tries[k] = r.tries;
        if (!r.data || rejected) return;
        // Without marks, the overview is also the photo check.
        if (k === "overview" && !marks) {
          const o = r.data as Parts["overview"];
          if (o && (!o.isPalm || o.problem !== "none")) {
            rejected = o.problem === "none" ? "not_palm" : o.problem;
            // Tell the app now, without waiting for the other parts.
            await set({ status: "rejected", parts: {}, error: { message: PROBLEM[rejected] ?? PROBLEM.not_palm, reason: "PHOTO", problem: rejected } });
            return;
          }
        }
        await set({ [`parts.${k}`]: r.data });
        done.add(k);
      };
      const done = new Set<PartKey>();
      await Promise.all(PART_KEYS.map(runPart));
      // Google was busy for the overview or the lines: one more round for what is missing, if time is left.
      const missing = PART_KEYS.filter((k) => !done.has(k));
      if (!rejected && missing.length && (missing.includes("overview") || missing.includes("lines")) && Date.now() - t0 < 85_000) {
        await sleep(1500);
        await Promise.all(missing.map(runPart));
      }
      await log("info", "palm timings", { markMs: tMark, marked: !!marked, totalMs: Date.now() - t0, tries });

      if (rejected) {
        await set({ status: "rejected", parts: {}, error: { message: PROBLEM[rejected] ?? PROBLEM.not_palm, reason: "PHOTO", problem: rejected } });
        return;
      }
      const doc = await J.findById(id).lean<PalmJobDoc>();
      const got = Object.keys((doc?.parts ?? {}) as object);
      if (!got.includes("overview") && !got.includes("lines")) {
        await set({ status: "failed", error: { message: "We could not read the palm right now. Nothing was used up. Please try again in a minute.", reason: "AI_DOWN" } });
        return;
      }
      // Counted once, only for a real reading.
      await U.findOneAndUpdate({ key: todayKey(customerId) }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86_400_000) } }, { upsert: true });
      await set({ status: "done", counted: true });
    } catch (e) {
      await log("error", "palm job crashed", { error: e instanceof Error ? e.message : String(e) });
      await set({ status: "failed", error: { message: "We could not read the palm right now. Nothing was used up. Please try again in a minute.", reason: "ERROR" } });
    }
  },

  async get(customerId: string, id: string): Promise<Result<PalmJobView>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Reading not found"));
    const { U, J } = await db();
    const d = await J.findOne({ _id: id, customerId }).lean<PalmJobDoc>();
    if (!d) return fail(AppErrors.notFound("Reading not found"));
    // A job stuck for 4 minutes (the server stopped mid-way) is reported as failed.
    if ((d.status === "marking" || d.status === "reading") && Date.now() - new Date(d.updatedAt).getTime() > 4 * 60_000) {
      await J.updateOne({ _id: id }, { $set: { status: "failed", error: { message: "This reading took too long. Nothing was used up. Please try again.", reason: "STUCK" } } });
      d.status = "failed";
      d.error = { message: "This reading took too long. Nothing was used up. Please try again.", reason: "STUCK" };
    }
    const st = (await astroSettingsService.get()).palm;
    const usedToday = d.status === "done" ? (await U.findOne({ key: todayKey(customerId) }).lean())?.count ?? 0 : null;
    return ok(view(d, st.dailyLimit, usedToday));
  },
};
