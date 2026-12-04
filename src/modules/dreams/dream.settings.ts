import "server-only";

/**
 * Sapno ka matlab (dream meaning): every rule the admin can change
 * (Admin → Dream Meaning). One document in `dream_settings`; missing fields
 * fall back to the defaults, so a new field never breaks an old document.
 */
import { z } from "zod";
import { Schema, model, models, type Model } from "mongoose";
import { cache } from "@/core/cache";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";

export interface DreamSettings {
  enabled: boolean;
  /** Free dream readings per person per IST day. 0 = none. */
  freePerDay: number;
  /** Readings in one IST day, everyone together (cost guard). 0 = no cap. */
  dailyGlobalCap: number;
  /** Readings per person in 10 minutes, any outcome (burst guard). */
  burstPer10Min: number;
  minChars: number;
  maxChars: number;
  /** Read the dream together with the person's own chart (dasha, gochar) when birth details are saved. */
  useChart: boolean;
  /** Keep dreams this many days (diary, reports). Reported ones stay until checked. */
  storeDays: number;
  /** Gemini model. Empty = the server default. */
  model: string;
  /** Second try when the first model is busy or down. */
  fallbackModel: string;
  /** Shown for display in admin stats (estimate). */
  costPerReadingPaise: number;
  disclaimer: string;
  ctaText: string;
  notDreamReply: string;
  unclearReply: string;
  /** Extra guidance for the AI's tone. Cannot switch off the safety rules. */
  extraInstructions: string;
  updatedAt?: string;
}

export const DEFAULT_DREAM: DreamSettings = {
  enabled: true,
  freePerDay: 3,
  dailyGlobalCap: 2000,
  burstPer10Min: 6,
  minChars: 12,
  maxChars: 1500,
  useChart: true,
  storeDays: 90,
  model: "",
  fallbackModel: "gemini-flash-latest",
  costPerReadingPaise: 10,
  disclaimer: "Dream meanings come from Swapna Shastra and the mind's own language. They are guidance, not a fixed prediction.",
  ctaText: "Talk to an astrologer about this dream",
  notDreamReply: "This does not look like a dream. To ask a question about your life, use Ask AstroUnkle.",
  unclearReply: "We could not understand the dream. Please write what you saw in a few full sentences, for example: \"I was swimming in a clear river and a white snake came near me.\"",
  extraInstructions: "",
};

const text = (max: number, min = 0) => z.string().trim().min(min).max(max);
const modelId = z.string().trim().max(80).regex(/^[a-z0-9.\-]*$/i, "Model name: letters, numbers, dot and dash");

export const dreamSettingsSchema = z.object({
  enabled: z.boolean(),
  freePerDay: z.number().int().min(0).max(50),
  dailyGlobalCap: z.number().int().min(0).max(1_000_000),
  burstPer10Min: z.number().int().min(1).max(60),
  minChars: z.number().int().min(5).max(200),
  maxChars: z.number().int().min(100).max(4000),
  useChart: z.boolean(),
  storeDays: z.number().int().min(0).max(365),
  model: modelId,
  fallbackModel: modelId,
  costPerReadingPaise: z.number().int().min(0).max(10_000),
  disclaimer: text(300),
  ctaText: text(100, 2),
  notDreamReply: text(300, 5),
  unclearReply: text(400, 5),
  extraInstructions: text(1500),
}).partial();

type Doc = { key: string; data: Partial<DreamSettings>; updatedAt?: Date };
const S = new Schema({ key: { type: String, unique: true, default: "main" }, data: { type: Schema.Types.Mixed, default: {} } }, { collection: "dream_settings", timestamps: true, versionKey: false });
const SettingsModel: Model<Doc> = (models.DreamSettings as Model<Doc>) ?? model<Doc>("DreamSettings", S);

const merge = (stored?: Partial<DreamSettings>): DreamSettings => ({ ...DEFAULT_DREAM, ...(stored ?? {}) });
const CACHE_KEY = "dream-settings";

export const dreamSettingsService = {
  /** Current settings (cached 30 s). Never fails: falls back to defaults. */
  async get(): Promise<DreamSettings> {
    const hit = cache.get<DreamSettings>(CACHE_KEY);
    if (hit) return hit;
    let stored: Partial<DreamSettings> | undefined;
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

  async update(input: unknown): Promise<Result<DreamSettings>> {
    const p = dreamSettingsSchema.safeParse(input);
    if (!p.success) {
      const first = p.error.issues[0];
      return fail(AppErrors.validation(first ? `${first.path.join(".") || "settings"}: ${first.message}` : "Check the settings", p.error.flatten()));
    }
    const next = merge({ ...(await this.get()), ...p.data });
    if (next.minChars >= next.maxChars) return fail(AppErrors.validation("The shortest dream must be shorter than the longest"));
    const { updatedAt: _u, ...data } = next;
    void _u;
    const { connectMongoose } = await import("@/core/db/mongoose");
    await connectMongoose();
    await SettingsModel.updateOne({ key: "main" }, { $set: { data } }, { upsert: true });
    cache.del(CACHE_KEY);
    return ok({ ...next, updatedAt: new Date().toISOString() });
  },
};
