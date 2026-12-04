import "server-only";

/**
 * Daily rashifal: every rule the admin can change (Admin → Daily Rashifal).
 * One document in `rashifal_settings`; missing fields fall back to the
 * defaults, so a new field never breaks an old document.
 */
import { z } from "zod";
import { Schema, model, models, type Model } from "mongoose";
import { cache } from "@/core/cache";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import type { RLang } from "./rashifal.types";

export type RashifalMode = "ai" | "rules";
export interface RashifalLangTexts { pushTitle: string; disclaimer: string }

export interface RashifalSettings {
  /** Show the personal rashifal and the sign rashifal in the app. */
  enabled: boolean;
  /** "ai": the AI writes the words (shared per chart, see rashifal.types.ts), "rules": written texts only. */
  mode: RashifalMode;
  /** Gemini model for the words. Empty = the server default. */
  model: string;
  /** Used for the second try when the first model is busy or down. Empty = the same model. */
  fallbackModel: string;
  /** AI writings per IST day, everyone together (cost guard). After it, written texts. 0 = no cap. */
  dailyAiCap: number;
  /** Morning push "Aaj ka din". The push group "daily" in Program settings must be on too. */
  pushEnabled: boolean;
  /** When the push comes if the customer did not choose (IST, HH:mm). */
  defaultTime: string;
  /** Times a customer can pick (IST, HH:mm). */
  times: string[];
  /** Words per language. `{score}` and `{sign}` are filled in. */
  texts: Record<RLang, RashifalLangTexts>;
  /** Extra guidance for the AI's tone. Cannot switch off the safety rules. */
  extraInstructions: string;
  /** Shown for display in admin stats (estimate). */
  costPerAiPaise: number;
  updatedAt?: string;
}

export const DEFAULT_RASHIFAL: RashifalSettings = {
  enabled: true,
  mode: "ai",
  model: "",
  fallbackModel: "gemini-flash-latest",
  dailyAiCap: 3000,
  pushEnabled: true,
  defaultTime: "07:00",
  times: ["05:30", "06:00", "06:30", "07:00", "07:30", "08:00", "08:30", "09:00", "10:00"],
  texts: {
    en: { pushTitle: "Your day today: {score}/10", disclaimer: "Read from your Moon sign, dasha and today's planets. Guidance, not a final prediction." },
    hi: { pushTitle: "आज का दिन: {score}/10", disclaimer: "आपकी चंद्र राशि, दशा और आज के ग्रहों से पढ़ा गया। यह मार्गदर्शन है, अंतिम भविष्यवाणी नहीं।" },
    hinglish: { pushTitle: "Aaj ka din: {score}/10", disclaimer: "Aapki Chandra rashi, dasha aur aaj ke grahon se padha gaya. Ye guidance hai, final prediction nahi." },
  },
  extraInstructions: "",
  costPerAiPaise: 5,
};

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:mm (24 hours)");
const langTexts = z.object({ pushTitle: z.string().trim().min(3).max(80), disclaimer: z.string().trim().max(300) });

export const rashifalSettingsSchema = z.object({
  enabled: z.boolean(),
  mode: z.enum(["ai", "rules"]),
  model: z.string().trim().max(80).regex(/^[a-z0-9.\-]*$/i, "Model name: letters, numbers, dot and dash"),
  fallbackModel: z.string().trim().max(80).regex(/^[a-z0-9.\-]*$/i, "Model name: letters, numbers, dot and dash"),
  dailyAiCap: z.number().int().min(0).max(1_000_000),
  pushEnabled: z.boolean(),
  defaultTime: HHMM,
  times: z.array(HHMM).min(1).max(24),
  texts: z.object({ en: langTexts, hi: langTexts, hinglish: langTexts }),
  extraInstructions: z.string().trim().max(1500),
  costPerAiPaise: z.number().int().min(0).max(10_000),
}).partial();

type Doc = { key: string; data: Partial<RashifalSettings>; updatedAt?: Date };
const S = new Schema({ key: { type: String, unique: true, default: "main" }, data: { type: Schema.Types.Mixed, default: {} } }, { collection: "rashifal_settings", timestamps: true, versionKey: false });
const SettingsModel: Model<Doc> = (models.RashifalSettings as Model<Doc>) ?? model<Doc>("RashifalSettings", S);

function merge(stored?: Partial<RashifalSettings>): RashifalSettings {
  const t = stored?.texts;
  return {
    ...DEFAULT_RASHIFAL, ...(stored ?? {}),
    texts: {
      en: { ...DEFAULT_RASHIFAL.texts.en, ...(t?.en ?? {}) },
      hi: { ...DEFAULT_RASHIFAL.texts.hi, ...(t?.hi ?? {}) },
      hinglish: { ...DEFAULT_RASHIFAL.texts.hinglish, ...(t?.hinglish ?? {}) },
    },
  };
}
const CACHE_KEY = "rashifal-settings";

export const rashifalSettingsService = {
  /** Current settings (cached 30 s). Never fails: falls back to defaults. */
  async get(): Promise<RashifalSettings> {
    const hit = cache.get<RashifalSettings>(CACHE_KEY);
    if (hit) return hit;
    let stored: Partial<RashifalSettings> | undefined;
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

  async update(input: unknown): Promise<Result<RashifalSettings>> {
    const p = rashifalSettingsSchema.safeParse(input);
    if (!p.success) {
      const first = p.error.issues[0];
      return fail(AppErrors.validation(first ? `${first.path.join(".") || "settings"}: ${first.message}` : "Check the settings", p.error.flatten()));
    }
    const current = await this.get();
    const next = merge({ ...current, ...p.data });
    next.times = [...new Set(next.times)].sort();
    if (!next.times.includes(next.defaultTime)) return fail(AppErrors.validation("The default time must be one of the times customers can pick"));
    const { updatedAt: _u, ...data } = next;
    void _u;
    const { connectMongoose } = await import("@/core/db/mongoose");
    await connectMongoose();
    await SettingsModel.updateOne({ key: "main" }, { $set: { data } }, { upsert: true });
    cache.del(CACHE_KEY);
    return ok({ ...next, updatedAt: new Date().toISOString() });
  },
};
