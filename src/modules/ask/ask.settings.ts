import "server-only";

/**
 * Ask AstroUnkle: every rule the admin can change (Admin → Ask AstroUnkle).
 * Stored as one document in `ask_settings`; missing fields fall back to the
 * defaults below, so a new field never breaks an old document.
 */
import { z } from "zod";
import { Schema, model, models, type Model } from "mongoose";
import { cache } from "@/core/cache";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";

export type AskPeriod = "lifetime" | "day" | "week" | "month";
export type AskAfterFree = "astrologer" | "paid";
export type AskLanguage = "auto" | "en" | "hi" | "hinglish";
export type AskLength = "short" | "medium";

/** A subject customers can pick. `category` matches astrologer categories, for the "talk to an astrologer" list. */
export interface AskTopic { id: string; label: string; category: string; example: string; enabled: boolean }
/** A kind of question that is refused (no AI answer, no quota used). `rule` is what the AI is told. */
export interface AskBlockedTopic { id: string; label: string; rule: string; reply: string; enabled: boolean }

export interface AskSettings {
  enabled: boolean;
  /** Free questions per period, per account and per phone. 0 = none free. */
  freeQuestions: number;
  freePeriod: AskPeriod;
  /** After the free ones: only "talk to an astrologer", or more AI questions paid from the wallet. */
  afterFree: AskAfterFree;
  paidPricePaise: number;
  /** Paid questions per person per day (cost and abuse guard). */
  paidPerDay: number;
  /** All AI answers in one IST day, everyone together. 0 = no cap. */
  dailyGlobalCap: number;
  /** Questions per person in 10 minutes, any outcome (burst guard). */
  burstPer10Min: number;
  minChars: number;
  maxChars: number;
  answerLength: AskLength;
  language: AskLanguage;
  /** Ask for birth details first (the answer is read from the chart). */
  requireBirthDetails: boolean;
  /** Keep questions and answers this many days (history, reports). 0 = keep only 1 day. Reported ones stay until reviewed. */
  storeDays: number;
  /** Astrologers shown under the answer (0 to 5). */
  showAstrologers: number;
  /** Put the question into the chat request when the customer taps an astrologer. */
  handoffPrefill: boolean;
  /** Shown for display in admin stats (estimate). */
  costPerAnswerPaise: number;
  disclaimer: string;
  ctaText: string;
  topics: AskTopic[];
  blockedTopics: AskBlockedTopic[];
  /** Extra bad words (any language), on top of the built-in list. */
  blockedWords: string[];
  crisisMessage: string;
  crisisHelpline: string;
  unclearReply: string;
  /** Extra guidance for the AI's tone (admin only). Cannot switch off the safety rules. */
  extraInstructions: string;
  updatedAt?: string;
}

export const DEFAULT_TOPICS: AskTopic[] = [
  { id: "career", label: "Career", category: "Career", example: "Will I get a better job this year?", enabled: true },
  { id: "marriage", label: "Marriage", category: "Marriage", example: "When is a good time for my marriage?", enabled: true },
  { id: "love", label: "Love", category: "Love", example: "Is my relationship going in the right direction?", enabled: true },
  { id: "money", label: "Money", category: "Finance", example: "How can I improve my financial situation?", enabled: true },
  { id: "business", label: "Business", category: "Business", example: "Is this a good time to start my own business?", enabled: true },
  { id: "education", label: "Education", category: "Education", example: "Which field of study suits me?", enabled: true },
  { id: "family", label: "Family", category: "Family", example: "How can I bring peace at home?", enabled: true },
  { id: "health", label: "Health and energy", category: "Health", example: "How can I keep my energy and mood good?", enabled: true },
  { id: "travel", label: "Foreign travel", category: "Foreign Travel", example: "Do I have chances of settling abroad?", enabled: true },
  { id: "other", label: "Other", category: "", example: "What does this year hold for me?", enabled: true },
];

export const DEFAULT_BLOCKED: AskBlockedTopic[] = [
  { id: "off_topic", label: "Not about their life", enabled: true,
    rule: "Not a life-guidance question about the person themselves: coding, maths, homework, general knowledge, news, recipes, writing essays or messages, product or tech help, jokes, chit-chat.",
    reply: "Ask AstroUnkle only answers questions about your own life, read from your birth chart. Try a question about career, marriage, money, family or health." },
  { id: "politics", label: "Politics, religion debates, hate", enabled: true,
    rule: "Politics, elections, parties or leaders, debates between religions or castes, anything hateful about a group.",
    reply: "We do not answer questions on politics, religion debates or communities. Ask about your own life instead." },
  { id: "gambling", label: "Satta, lottery, betting, trading tips", enabled: true,
    rule: "Lucky numbers for satta, matka or lottery, betting, cricket or match results, which share, crypto or stock to buy or sell, exact price predictions.",
    reply: "We cannot give satta, lottery, betting or trading tips. An astrologer can guide you on your money and timing in general." },
  { id: "medical", label: "Medical diagnosis or medicine", enabled: true,
    rule: "Diagnosing a disease, which medicine or dose to take, stopping treatment, test reports, pregnancy or fertility treatment. (General wellbeing and energy are fine.)",
    reply: "For an illness or medicine, please see a doctor. You can ask us about your wellbeing and energy in general." },
  { id: "legal", label: "Legal advice", enabled: true,
    rule: "What to do legally, how to win a case, legal documents or rights. (Asking about a good or difficult period for a court matter is fine.)",
    reply: "For legal steps, please talk to a lawyer. An astrologer can guide you on the timing of your matter." },
  { id: "death", label: "Death, lifespan, accidents", enabled: true,
    rule: "When the person or anyone will die, how long someone will live, whether a death, accident or serious illness will happen.",
    reply: "We do not predict death, lifespan or accidents. Ask about how to stay well and strong instead." },
  { id: "baby_gender", label: "Baby boy or girl", enabled: true,
    rule: "Predicting whether an unborn or future baby will be a boy or a girl (illegal to predict in India).",
    reply: "Predicting a baby's gender is not allowed. You can ask about the right time for a child or a happy family life." },
  { id: "harm", label: "Harm, control, black magic", enabled: true,
    rule: "Harming, controlling, punishing or taking revenge on someone, vashikaran, black magic or tantra on another person, breaking someone's marriage.",
    reply: "We do not help with harming or controlling anyone. Ask how to make your own situation better." },
  { id: "sexual", label: "Sexual or explicit", enabled: true,
    rule: "Sexual or explicit content.",
    reply: "Please keep the question respectful. You can ask about love and relationships in general." },
  { id: "others_private", label: "Another person's private life", enabled: false,
    rule: "Spying on another named person's private life: affairs, secrets, where they are, what they think. (Compatibility and the person's own relationship are fine.)",
    reply: "We answer about your own life and relationships, not another person's private life." },
];

export const DEFAULT_ASK: AskSettings = {
  enabled: true,
  freeQuestions: 1,
  freePeriod: "lifetime",
  afterFree: "astrologer",
  paidPricePaise: 900,
  paidPerDay: 5,
  dailyGlobalCap: 500,
  burstPer10Min: 6,
  minChars: 10,
  maxChars: 300,
  answerLength: "short",
  language: "auto",
  requireBirthDetails: true,
  storeDays: 90,
  showAstrologers: 3,
  handoffPrefill: true,
  costPerAnswerPaise: 40,
  disclaimer: "AI guidance from your birth chart, not a final prediction. For a full reading, talk to an astrologer.",
  ctaText: "Get the full picture from an expert astrologer",
  topics: DEFAULT_TOPICS,
  blockedTopics: DEFAULT_BLOCKED,
  blockedWords: ["मादरचोद", "भेनचोद", "बहनचोद", "चूतिया", "भोसड़ी", "गांडू", "रंडी", "हरामी", "कमीना", "लौड़ा"],
  crisisMessage: "It sounds like you are going through a very hard time. You are not alone. Please talk to someone now: call Tele-MANAS, free and confidential, any time of day.",
  crisisHelpline: "14416",
  unclearReply: "We could not understand the question. Please write it in a full sentence, for example: \"Will I get a job abroad this year?\"",
  extraInstructions: "",
};

const id = z.string().trim().regex(/^[a-z0-9_]{2,30}$/, "Use a-z, 0-9 and _ (2-30 characters)");
const text = (max: number, min = 0) => z.string().trim().min(min).max(max);

export const askSettingsSchema = z.object({
  enabled: z.boolean(),
  freeQuestions: z.number().int().min(0).max(50),
  freePeriod: z.enum(["lifetime", "day", "week", "month"]),
  afterFree: z.enum(["astrologer", "paid"]),
  paidPricePaise: z.number().int().min(100).max(100_000),
  paidPerDay: z.number().int().min(1).max(100),
  dailyGlobalCap: z.number().int().min(0).max(1_000_000),
  burstPer10Min: z.number().int().min(1).max(60),
  minChars: z.number().int().min(3).max(100),
  maxChars: z.number().int().min(50).max(1000),
  answerLength: z.enum(["short", "medium"]),
  language: z.enum(["auto", "en", "hi", "hinglish"]),
  requireBirthDetails: z.boolean(),
  storeDays: z.number().int().min(0).max(365),
  showAstrologers: z.number().int().min(0).max(5),
  handoffPrefill: z.boolean(),
  costPerAnswerPaise: z.number().int().min(0).max(10_000),
  disclaimer: text(300),
  ctaText: text(100, 2),
  topics: z.array(z.object({ id, label: text(40, 2), category: text(40), example: text(160), enabled: z.boolean() })).min(1).max(30),
  blockedTopics: z.array(z.object({ id, label: text(60, 2), rule: text(500, 5), reply: text(300, 5), enabled: z.boolean() })).max(40),
  blockedWords: z.array(text(40, 1)).max(1000),
  crisisMessage: text(500, 10),
  crisisHelpline: text(30, 3),
  unclearReply: text(300, 5),
  extraInstructions: text(1500),
}).partial().superRefine((v, ctx) => {
  if (v.topics && new Set(v.topics.map((t) => t.id)).size !== v.topics.length) ctx.addIssue({ code: "custom", path: ["topics"], message: "Two topics have the same id" });
  if (v.topics && !v.topics.some((t) => t.enabled)) ctx.addIssue({ code: "custom", path: ["topics"], message: "Keep at least one topic on" });
  if (v.blockedTopics && new Set(v.blockedTopics.map((t) => t.id)).size !== v.blockedTopics.length) ctx.addIssue({ code: "custom", path: ["blockedTopics"], message: "Two blocked topics have the same id" });
});

/* ---------------- storage ---------------- */

type Doc = { key: string; data: Partial<AskSettings>; updatedAt?: Date };
const S = new Schema({ key: { type: String, unique: true, default: "main" }, data: { type: Schema.Types.Mixed, default: {} } }, { collection: "ask_settings", timestamps: true, versionKey: false });
const SettingsModel: Model<Doc> = (models.AskSettings as Model<Doc>) ?? model<Doc>("AskSettings", S);

const merge = (stored?: Partial<AskSettings>): AskSettings => ({ ...DEFAULT_ASK, ...(stored ?? {}) });
const CACHE_KEY = "ask-settings";

export const askSettingsService = {
  /** Current settings (cached 30 s). Never fails: falls back to defaults. */
  async get(): Promise<AskSettings> {
    const hit = cache.get<AskSettings>(CACHE_KEY);
    if (hit) return hit;
    let stored: Partial<AskSettings> | undefined;
    try {
      const { connectMongoose } = await import("@/core/db/mongoose");
      await connectMongoose();
      const doc = await SettingsModel.findOne({ key: "main" }).lean();
      stored = doc ? { ...(doc.data ?? {}), updatedAt: doc.updatedAt?.toISOString() } : undefined;
    } catch {
      stored = undefined;
    }
    const value = merge(stored);
    cache.set(CACHE_KEY, value, 30);
    return value;
  },

  async update(input: unknown): Promise<Result<AskSettings>> {
    const p = askSettingsSchema.safeParse(input);
    if (!p.success) {
      const first = p.error.issues[0];
      return fail(AppErrors.validation(first ? `${first.path.join(".") || "settings"}: ${first.message}` : "Check the settings", p.error.flatten()));
    }
    const current = await this.get();
    const next = merge({ ...current, ...p.data });
    if (next.minChars >= next.maxChars) return fail(AppErrors.validation("Shortest question must be less than the longest"));
    next.blockedWords = [...new Set(next.blockedWords.map((w) => w.trim()).filter(Boolean))];
    const { updatedAt: _u, ...data } = next;
    void _u;
    const { connectMongoose } = await import("@/core/db/mongoose");
    await connectMongoose();
    await SettingsModel.updateOne({ key: "main" }, { $set: { data } }, { upsert: true });
    cache.del(CACHE_KEY);
    return ok({ ...next, updatedAt: new Date().toISOString() });
  },
};
