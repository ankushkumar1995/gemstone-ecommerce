import "server-only";

/**
 * AI face reading (Samudrik Shastra, Mukh Samudrika) from one photo of the
 * face, made in the background like the palm reading.
 *
 *   start   checks the photo and the daily limit, creates a job, returns at once;
 *           the work runs after the response (Next `after`).
 *   run     1. Mark (spatial model): one clear adult face, looking at the camera?
 *              Feature points, moles, shapes. Code then MEASURES the face (the
 *              three zones, width to length, eye spacing, brow height, nose and
 *              mouth width, lips, jaw, chin, where each mole sits). A bad photo,
 *              a child, or a covered face stops here and does not count.
 *           2. Read in 4 parts AT THE SAME TIME (overview, features, life,
 *              guidance) from the photo + measured facts, each with its own time
 *              limit and the backup model, saved the moment it is ready.
 *   get     what is ready so far (the app polls it).
 * The photo lives only in memory for the job and is never stored. The reading
 * never comments on looks, skin colour, weight, age, caste or health.
 */
import { z } from "zod";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { geminiConfigured, geminiGenerate, GeminiError } from "@/core/ai/gemini";
import { astroSettingsService } from "@/modules/astro-settings";
import { imageSize } from "@/modules/palm/palm.geometry";
import { FACE_PROBLEMS, MARK_PROMPT, markSchema, measuredFacts, toMarks, type FaceMarks, type MarkResult } from "./face.geometry";
import type { FaceJobDoc, FaceJobStatus } from "./face.model";

export type { FaceMarks } from "./face.geometry";

const MAX_BYTES = 3_200_000;
const MARK_MS = 20_000;
const PART_MS = 40_000;
const PART_BUDGET_MS = 70_000;

/* ---------------- reading parts ---------------- */

const s = (max: number) => z.string().max(max);
const list = <T extends z.ZodTypeAny>(item: T, max: number) => z.array(item.nullable().catch(null)).max(max * 2).transform((xs) => xs.filter((x): x is z.infer<T> => x !== null).slice(0, max)).nullable().catch(null);
const opt = <T extends z.ZodTypeAny>(t: T) => t.nullable().catch(null);
export const FEATURE_KEYS = ["forehead", "eyebrows", "eyes", "nose", "cheeks", "lips", "chin", "jaw", "ears"] as const;

const PARTS = {
  overview: {
    tokens: 3500,
    schema: z.object({
      isFace: z.boolean().catch(true),
      problem: z.enum(FACE_PROBLEMS).catch("none"),
      title: opt(s(160)),
      summary: opt(s(2400)),
      faceShape: opt(z.object({ type: s(30), element: z.enum(["prithvi", "jal", "agni", "vayu", "akash", "mixed"]).catch("mixed"), why: s(500).catch(""), meaning: s(1000) })),
      uniqueFeatures: list(z.object({ feature: s(200), meaning: s(700) }), 6),
    }),
    task: `YOUR PART: the overview.
- First check the photo strictly. isFace=false with problem "multiple_faces" if more than one face is visible; "side_face" if the face is turned away; "eyes_closed"; "covered" (mask, sunglasses, hand, hair over the face); "partial" if the hairline or chin is cut off; "blurry" or "too_dark"; "child" only if the person clearly looks like a child or a young teenager (they confirmed they are 18 or older; a young adult is fine); "not_face" for anything else. Then every other field null. Only one clear adult face gets isFace=true.
- "title": a personal headline of 6-12 words about who this person is (for example "A calm planner with a quiet inner fire"); never words like "face reading" or "analysis".
- "summary": 200-260 words to the person as "you": the strongest features of this face read together into one picture of their nature, strengths and direction, the way a Samudrik acharya speaks.
- "faceShape": the face shape in the reply language ("type"), its element in Samudrik terms (prithvi = square/earth, jal = round/water, agni = triangle or pointed/fire, vayu = long/air, akash = oval and balanced/space, or mixed), "why" from what is seen, "meaning" 70-110 words.
- "uniqueFeatures": the 3 to 5 most distinctive things on this face and what each says (40-80 words each).`,
    shape: `{"isFace":bool,"problem":"none|not_face|multiple_faces|side_face|eyes_closed|covered|blurry|too_dark|partial|child","title":str,"summary":str,"faceShape":{"type":str,"element":"prithvi|jal|agni|vayu|akash|mixed","why":str,"meaning":str},"uniqueFeatures":[{"feature":str,"meaning":str}]}`,
  },
  features: {
    tokens: 6500,
    schema: z.object({
      features: list(z.object({ key: z.enum(FEATURE_KEYS), name: s(40).catch(""), observation: s(500).catch(""), meaning: s(1500) }), 9),
      moles: list(z.object({ where: s(80), meaning: s(700) }), 10),
    }),
    task: `YOUR PART: every feature, one by one, as Samudrik Shastra reads it.
- "features": forehead, eyebrows, eyes, nose, cheeks, lips, chin, jaw, and ears if visible. "name" in the reply language. "observation": exactly what is seen and measured on THIS face (use the measured facts). "meaning": 90-140 words built on that observation: the traits, the gifts, the habits to watch, combining it with other features where it fits.
- "moles": ONLY the moles listed in the measured facts, in the same places ("where" in the reply language) with their traditional Samudrik meaning, 40-80 words each. An empty list if there are none. Never invent a mole.`,
    shape: `{"features":[{"key":"forehead|eyebrows|eyes|nose|cheeks|lips|chin|jaw|ears","name":str,"observation":str,"meaning":str}],"moles":[{"where":str,"meaning":str}]}`,
  },
  life: {
    tokens: 5000,
    schema: z.object({
      areas: opt(z.object({ personality: s(1400), career: s(1400), money: s(1400), love: s(1400), family: s(1400), energy: s(1400) }).partial()),
      zones: list(z.object({ zone: z.enum(["upper", "middle", "lower"]), ages: s(30), title: s(100), text: s(900) }), 3),
    }),
    task: `YOUR PART: life areas and the three zones.
- "areas": personality, career, money, love (and marriage), family, energy (vitality, rest and stress only, never an illness): 90-130 words each, practical and personal, each grounded in specific features of this face.
- "zones": the three zones of Samudrik Shastra, upper (forehead: the early years, roughly 15-30, learning and thinking), middle (brows to nose base: roughly 31-50, career and drive) and lower (nose base to chin: 51 and later, will, stability and family). For each: "ages", a short "title", and 60-100 words using the measured zone sizes (a larger zone is a stronger phase).`,
    shape: `{"areas":{"personality":str,"career":str,"money":str,"love":str,"family":str,"energy":str},"zones":[{"zone":"upper|middle|lower","ages":str,"title":str,"text":str}]}`,
  },
  guidance: {
    tokens: 4000,
    schema: z.object({
      strengths: list(s(260), 6),
      careAreas: list(s(260), 4),
      suitedWork: list(z.object({ field: s(80), why: s(300) }), 5),
      remedies: list(z.object({ title: s(100), how: s(450) }), 3),
      askAnExpert: list(s(220), 4),
    }),
    task: `YOUR PART: strengths and guidance.
- "strengths": 4-6, "careAreas": 3-4 habits or tendencies to watch, each one full sentence tied to a feature of this face.
- "suitedWork": 3-5 kinds of work this face suggests a natural pull toward, each with one sentence why (from the features). Never limit anyone by gender.
- "remedies": 2 or 3 simple free remedies tied to what you saw (a mantra with count and day, a habit, a daan of a simple item). Never a gemstone, paid pooja or product.
- "askAnExpert": 3 or 4 sharp questions to take to an astrologer next.`,
    shape: `{"strengths":[str],"careAreas":[str],"suitedWork":[{"field":str,"why":str}],"remedies":[{"title":str,"how":str}],"askAnExpert":[str]}`,
  },
} as const;
type PartKey = keyof typeof PARTS;
const PART_KEYS = Object.keys(PARTS) as PartKey[];
type Parts = { [K in PartKey]?: z.infer<(typeof PARTS)[K]["schema"]> };
export type FaceReading = z.infer<typeof PARTS.overview.schema> & Partial<z.infer<typeof PARTS.features.schema> & z.infer<typeof PARTS.life.schema> & z.infer<typeof PARTS.guidance.schema>>;

const LANG: Record<string, string> = {
  en: "Write in simple, warm English for Indian readers.",
  hi: "Write in simple, warm Hindi (Devanagari script), with the Samudrik terms (Lalaat for the forehead, Bhrukuti for the brows, Netra, Nasika, Adhar, Chibuk, Til).",
  hinglish: "Write in warm Hinglish (Hindi in English letters, the way people text in India), with the Samudrik terms (Lalaat, Bhaunh, Netra, Naak, Hoth, Thodi, Til).",
};

function system(lang: string): string {
  return `You are an acharya of Samudrik Shastra (the Indian science of reading the body and face, Mukh Samudrika), who has read faces for a lifetime and also knows the face-reading traditions of other cultures. You write a personal reading inside an astrology app. The reading is written in parts by several writers at once; you write ONLY the part you are asked for.
You get the face photo and, when available, MEASURED FACTS found on this exact photo. Treat the measured facts as true; use the photo for everything else.
Be specific to THIS face: every meaning starts from something seen or measured and combines features like a real acharya. Never write a sentence that could fit any face.
Respect, always: NEVER comment on beauty, attractiveness, looks, skin colour or complexion, weight, age, hair, make-up, race, caste, religion, region or gender identity. Never guess who the person is, and never assume their gender: write gender-neutral (in Hindi and Hinglish use "aap ... karte hain", never "karti hain" or "karte ho"). Never mention any health condition, illness or disease, death or lifespan. No fear, no guarantees, no stereotypes. Say "may", "suggests", "tends to". Do not greet, do not talk about yourself, AI, models or this app.
${LANG[lang] ?? LANG.en}
Reply with JSON only.`;
}

/** Defence in depth on top of the instructions. */
const BANNED = /\b(die|dies|death|deadly|lifespan|cancer|tumou?r|heart attack|stroke|divorce)\b|(मृत्यु|मौत|तलाक|कैंसर)/i;
/** Words about looks: the sentence that has one is dropped. */
const LOOKS = /\b(beautiful|beauty|handsome|pretty|attractive|attractiveness|unattractive|ugly|good-looking|gorgeous|cute|fat|obese|overweight|skinny|thin face|complexion|fair skin|dark skin|wheatish|skin tone|skin colou?r|caste|race|racial)\b|(सुंदर|सुन्दर|खूबसूरत|बदसूरत|मोटा|मोटी|रंग गोरा|गोरा|सांवला|काला रंग|sundar|khoobsurat|khubsurat|badsurat|gora|gori|saanwla|sanwla)/i;
const SAFE = "This part is best read by an expert, in person.";
function sentences(t: string): string {
  const parts = t.split(/(?<=[.!?।])\s+/);
  const kept = parts.filter((p) => !LOOKS.test(p));
  return kept.length ? kept.join(" ") : SAFE;
}
/** A greeting at the start ("Namaste!") is dropped: the reading speaks straight to the person. */
const GREETING = /^\s*(namaste|namaskar|hello|hi|dear friend|नमस्ते|नमस्कार)[\s!,.।-]*/i;
function sanitize<T>(v: T): T {
  if (typeof v === "string") { const t = v.replace(GREETING, ""); return (BANNED.test(t) ? SAFE : LOOKS.test(t) ? sentences(t) : t) as T; }
  if (Array.isArray(v)) return v.filter((x) => !(typeof x === "string" && (BANNED.test(x) || LOOKS.test(x)))).map((x) => sanitize(x)) as T;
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
  const { FaceUsageModel, FaceJobModel } = await import("./face.model");
  return { U: FaceUsageModel, J: FaceJobModel };
}
const todayKey = (customerId: string) => `${customerId}:${new Date(Date.now() + 330 * 60_000).toISOString().slice(0, 10)}`;
const parseJson = (t: string) => JSON.parse(t.replace(/^```json\s*|```\s*$/g, ""));
const PART_TOP: Record<PartKey, string[]> = { overview: ["isFace", "title", "summary"], features: ["features", "moles"], life: ["areas", "zones"], guidance: ["strengths", "remedies", "suitedWork"] };
const FEATURE_ALIAS: Record<string, string> = { brow: "eyebrows", brows: "eyebrows", eyebrow: "eyebrows", eye: "eyes", mouth: "lips", lip: "lips", ear: "ears", cheek: "cheeks", cheekbones: "cheeks", jawline: "jaw", lalaat: "forehead" };
/** Models sometimes answer a bare list, wrap the answer in one more object, or name a feature "the_nose". Put it back in shape. */
function repair(k: PartKey, raw: unknown): unknown {
  let v = raw;
  if (Array.isArray(v) && k === "features") v = { features: v };
  if (v && typeof v === "object" && !Array.isArray(v) && !PART_TOP[k].some((x) => x in (v as object))) {
    const inner = Object.values(v as object).find((x) => x && typeof x === "object" && !Array.isArray(x) && PART_TOP[k].some((y) => y in (x as object)));
    if (inner) v = inner;
  }
  if (k === "features" && v && typeof v === "object" && Array.isArray((v as { features?: unknown }).features)) {
    (v as { features: { key?: unknown }[] }).features = (v as { features: { key?: unknown }[] }).features.map((f) => {
      const key = String(f?.key ?? "").toLowerCase().replace(/^the[\s_-]*/, "").replace(/[^a-z]/g, "");
      return { ...f, key: FEATURE_ALIAS[key] ?? key };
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
    const text = await geminiGenerate({ system: "You locate things in images precisely and answer with JSON only.", prompt: MARK_PROMPT, image, json: true, temperature: 0.1, maxOutputTokens: 5000, timeoutMs: MARK_MS, model });
    const p = markSchema.safeParse(parseJson(text));
    if (!p.success) { await log("warn", "face marks unusable", { issue: p.error.issues[0]?.message }); return null; }
    return p.data;
  } catch (e) {
    await log("warn", "face marking failed", { model, error: e instanceof Error ? e.message.slice(0, 200) : String(e) });
    return null;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** One part: each model tried twice with a short wait (Google is often "busy" for a moment), main first, inside one time budget. */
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
        temperature: n % 2 ? 0.4 : 0.6, maxOutputTokens: P.tokens, timeoutMs: Math.min(PART_MS, left), model,
      });
      const p = P.schema.safeParse(repair(k, parseJson(text)));
      tries.push(`${model}:${p.success ? "ok" : "bad"}:${Date.now() - t0}`);
      if (p.success) return { data: p.data as Parts[K], tries: tries.join(" ") };
    } catch (e) {
      const status = e instanceof GeminiError ? e.status : 0;
      tries.push(`${model}:${status || "err"}:${Date.now() - t0}`);
      if ((status === 404 || status === 400) && n % 2 === 0) { plan.splice(n + 1, 1); continue; }
      if (status === 503 || status === 429) await sleep(1200 + Math.random() * 800);
    }
  }
  return { data: null, tries: tries.join(" ") };
}

const PROBLEM: Record<string, string> = {
  not_face: "We could not find a face in this photo. Please take a clear photo of your face.",
  multiple_faces: "Please use a photo with only your face in it.",
  side_face: "Please look straight at the camera, not to the side.",
  eyes_closed: "Your eyes look closed. Please keep them open and look at the camera.",
  covered: "Part of the face is covered. Please remove glasses, mask or hair from the face.",
  blurry: "The photo is blurry. Hold the phone steady at arm's length.",
  too_dark: "The photo is too dark. Face a window or a bright light.",
  partial: "Part of the face is cut off. Show the whole face, from the hairline to the chin.",
  child: "Face reading is only for adults. Please use a photo of an adult who has agreed to it.",
};

export interface FaceJobView {
  id: string;
  status: FaceJobStatus;
  marks: FaceMarks | null;
  reading: Partial<FaceReading> | null;
  ready: PartKey[];
  error: { message: string; reason: string; problem?: string } | null;
  usedToday: number | null;
  dailyLimit: number;
}

function view(d: FaceJobDoc, dailyLimit: number, usedToday: number | null): FaceJobView {
  const parts = (d.parts ?? {}) as Parts;
  const ready = PART_KEYS.filter((k) => parts[k]);
  const merged = ready.length ? sanitize(Object.assign({}, ...ready.map((k) => parts[k]))) as Partial<FaceReading> : null;
  return { id: String(d._id), status: d.status, marks: (d.marks as FaceMarks | null) ?? null, reading: merged, ready, error: d.error, usedToday, dailyLimit };
}

export const faceService = {
  async status(customerId: string): Promise<{ enabled: boolean; dailyLimit: number; usedToday: number }> {
    const st = (await astroSettingsService.get()).face;
    const { U } = await db();
    const row = await U.findOne({ key: todayKey(customerId) }).lean();
    return { enabled: st.enabled && geminiConfigured(), dailyLimit: st.dailyLimit, usedToday: row?.count ?? 0 };
  },

  async start(customerId: string, input: { image: string; consent: boolean; lang?: "en" | "hi" | "hinglish" }): Promise<Result<{ job: FaceJobView; work: (() => Promise<void>) | null }>> {
    const st = (await astroSettingsService.get()).face;
    if (!st.enabled || !geminiConfigured()) return fail(AppErrors.validation("Face reading is not available right now.", { reason: "OFF" }));
    if (!input.consent) return fail(AppErrors.validation("Please confirm that this is your photo, or that the person agreed.", { reason: "CONSENT" }));
    const b64 = input.image.replace(/^data:image\/\w+;base64,/, "");
    let buf: Buffer;
    try { buf = Buffer.from(b64, "base64"); } catch { return fail(AppErrors.validation("The photo could not be read. Please try another.", { reason: "BAD_IMAGE" })); }
    if (buf.length < 15_000) return fail(AppErrors.validation("The photo is too small. Please take a clearer photo.", { reason: "BAD_IMAGE" }));
    if (buf.length > MAX_BYTES) return fail(AppErrors.validation("The photo is too large. Please crop it to your face.", { reason: "TOO_LARGE" }));
    const mime = sniff(buf);
    if (!mime) return fail(AppErrors.validation("Please use a JPG, PNG or WebP photo.", { reason: "BAD_IMAGE" }));

    const { U, J } = await db();
    const running = await J.findOne({ customerId, status: { $in: ["marking", "reading"] }, createdAt: { $gte: new Date(Date.now() - 4 * 60_000) } }).sort({ createdAt: -1 }).lean<FaceJobDoc>();
    if (running) return ok({ job: view(running, st.dailyLimit, null), work: null });
    const used = (await U.findOne({ key: todayKey(customerId) }).lean())?.count ?? 0;
    if (used >= st.dailyLimit) return fail(AppErrors.rateLimited(`You have used today's ${st.dailyLimit} face readings. Come back tomorrow, or talk to an astrologer now.`, { reason: "DAILY_LIMIT" }));

    const lang = input.lang && LANG[input.lang] ? input.lang : "en";
    const doc = await J.create({ customerId, status: "marking", lang, parts: {}, expiresAt: new Date(Date.now() + 6 * 3_600_000) });
    const id = String(doc._id);
    const image = { mimeType: mime, base64: buf.toString("base64") };
    const size = imageSize(buf);
    const work = () => this.run(id, customerId, { image, size, lang });
    return ok({ job: view(doc.toObject() as FaceJobDoc, st.dailyLimit, null), work });
  },

  /** The background work for one job. Never throws: every outcome is written to the job. */
  async run(id: string, customerId: string, x: { image: Img; size: { w: number; h: number } | null; lang: string }): Promise<void> {
    const { U, J } = await db();
    const st = (await astroSettingsService.get()).face;
    const t0 = Date.now();
    const set = (patch: Record<string, unknown>) => J.updateOne({ _id: id }, { $set: patch }).catch(() => undefined);
    const reject = (problem: string) => set({ status: "rejected", parts: {}, error: { message: PROBLEM[problem] ?? PROBLEM.not_face, reason: "PHOTO", problem } });
    try {
      const marked = st.marks && x.size ? await mark(st.markModel, x.image) : null;
      const known = marked && marked.problem !== "none" && (FACE_PROBLEMS as readonly string[]).includes(marked.problem);
      if (marked && (!marked.isFace || known)) { await reject(known ? marked.problem : "not_face"); return; }
      const marks = marked && x.size ? toMarks(marked, x.size.w / x.size.h) : null;
      await set({ status: "reading", marks });
      const tMark = Date.now() - t0;

      const facts = marked && x.size ? measuredFacts(marked, x.size.w, x.size.h) : [];
      const factText = facts.length
        ? `MEASURED FACTS on this photo (true; build on them):\n${facts.map((f) => `- ${f}`).join("\n")}`
        : "No measured facts: read everything carefully from the photo itself, and report no moles unless they are clearly visible.";
      const models: [string, string] = [st.readModel, st.fallbackModel || st.readModel];
      const tries: Record<string, string> = {};
      let rejected = null as string | null;
      const done = new Set<PartKey>();
      const runPart = async (k: PartKey) => {
        const r = await part(k, { lang: x.lang, facts: factText, image: x.image, models });
        tries[k] = r.tries;
        if (!r.data || rejected) return;
        // Without marks, the overview is also the photo check.
        if (k === "overview" && !marks) {
          const o = r.data as Parts["overview"];
          if (o && (!o.isFace || o.problem !== "none")) {
            rejected = o.problem === "none" ? "not_face" : o.problem;
            await reject(rejected);
            return;
          }
        }
        await set({ [`parts.${k}`]: r.data });
        done.add(k);
      };
      await Promise.all(PART_KEYS.map(runPart));
      const missing = PART_KEYS.filter((k) => !done.has(k));
      if (!rejected && missing.length && (missing.includes("overview") || missing.includes("features")) && Date.now() - t0 < 85_000) {
        await sleep(1500);
        await Promise.all(missing.map(runPart));
      }
      await log("info", "face timings", { markMs: tMark, marked: !!marked, totalMs: Date.now() - t0, tries });
      if (rejected) { await reject(rejected); return; }
      const doc = await J.findById(id).lean<FaceJobDoc>();
      const got = Object.keys((doc?.parts ?? {}) as object);
      if (!got.includes("overview") && !got.includes("features")) {
        await set({ status: "failed", error: { message: "We could not read the face right now. Nothing was used up. Please try again in a minute.", reason: "AI_DOWN" } });
        return;
      }
      await U.findOneAndUpdate({ key: todayKey(customerId) }, { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 2 * 86_400_000) } }, { upsert: true });
      await set({ status: "done", counted: true });
    } catch (e) {
      await log("error", "face job crashed", { error: e instanceof Error ? e.message : String(e) });
      await set({ status: "failed", error: { message: "We could not read the face right now. Nothing was used up. Please try again in a minute.", reason: "ERROR" } });
    }
  },

  async get(customerId: string, id: string): Promise<Result<FaceJobView>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Reading not found"));
    const { U, J } = await db();
    const d = await J.findOne({ _id: id, customerId }).lean<FaceJobDoc>();
    if (!d) return fail(AppErrors.notFound("Reading not found"));
    if ((d.status === "marking" || d.status === "reading") && Date.now() - new Date(d.updatedAt).getTime() > 4 * 60_000) {
      const error = { message: "This reading took too long. Nothing was used up. Please try again.", reason: "STUCK" };
      await J.updateOne({ _id: id }, { $set: { status: "failed", error } });
      d.status = "failed";
      d.error = error;
    }
    const st = (await astroSettingsService.get()).face;
    const usedToday = d.status === "done" ? (await U.findOne({ key: todayKey(customerId) }).lean())?.count ?? 0 : null;
    return ok(view(d, st.dailyLimit, usedToday));
  },
};
