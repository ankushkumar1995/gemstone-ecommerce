import "server-only";
/**
 * Dream meaning storage.
 *   dreams        one row per dream (any outcome): the customer's dream diary.
 *                 Kept `storeDays` (admin); reported rows stay until checked.
 *   dream_usage   counters: free readings per person per day, the daily cap
 *                 for everyone, the 10-minute burst guard.
 */
import { Schema, model, models, type Model } from "mongoose";

export type DreamStatus = "answered" | "not_dream" | "unclear" | "abusive" | "contact" | "crisis" | "failed" | "limit";
export type DreamWhen = "early_night" | "midnight" | "dawn" | "day" | "unknown";
export type DreamFeeling = "happy" | "peaceful" | "scared" | "sad" | "confused" | "angry" | "neutral";
export type DreamRecurring = "first" | "sometimes" | "often";
export type DreamPhal = "shubh" | "mishrit" | "savdhani";

export interface DreamSymbol {
  /** English slug, the same for the same thing in every language ("snake", "flowing_water"), for the diary's "seen again" count. */
  key: string;
  name: string;
  shastra: string;
  mind: string;
  here: string;
}

export interface DreamReading {
  title: string;
  phal: DreamPhal;
  essence: string;
  symbols: DreamSymbol[];
  mind: string;
  chart: string | null;
  message: string;
  steps: string[];
  remedy: { title: string; how: string } | null;
  doNot: string[];
  followUps: string[];
}

export interface DreamDoc {
  _id: unknown;
  customerId: string;
  requestId: string;
  text: string;
  when: DreamWhen;
  feeling: DreamFeeling | null;
  recurring: DreamRecurring | null;
  status: DreamStatus;
  reason: string | null;
  reading: DreamReading | null;
  symbols: string[];
  lang: string | null;
  chartUsed: boolean;
  ms: number;
  report: { reason: string; note: string; at: string } | null;
  review: { status: "ok" | "bad"; note: string; by: string; at: string } | null;
  createdAt: Date;
  expiresAt: Date | null;
}

const D = new Schema<DreamDoc>(
  {
    customerId: { type: String, required: true },
    requestId: { type: String, required: true },
    text: { type: String, default: "" },
    when: { type: String, default: "unknown" },
    feeling: { type: String, default: null },
    recurring: { type: String, default: null },
    status: { type: String, required: true },
    reason: { type: String, default: null },
    reading: { type: Schema.Types.Mixed, default: null },
    symbols: { type: [String], default: [] },
    lang: { type: String, default: null },
    chartUsed: { type: Boolean, default: false },
    ms: { type: Number, default: 0 },
    report: { type: Schema.Types.Mixed, default: null },
    review: { type: Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, default: null },
  },
  { collection: "dreams", versionKey: false },
);
D.index({ customerId: 1, requestId: 1 }, { unique: true });
D.index({ customerId: 1, createdAt: -1 });
D.index({ createdAt: -1 });
D.index({ status: 1, createdAt: -1 });
D.index({ "report.at": -1 }, { sparse: true });
D.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface DreamUsageDoc { key: string; count: number; expiresAt: Date | null }
const U = new Schema<DreamUsageDoc>({ key: { type: String, required: true, unique: true }, count: { type: Number, default: 0 }, expiresAt: { type: Date, default: null } }, { collection: "dream_usage", versionKey: false });
U.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const DreamModel: Model<DreamDoc> = (models.Dream as Model<DreamDoc>) ?? model<DreamDoc>("Dream", D);
export const DreamUsageModel: Model<DreamUsageDoc> = (models.DreamUsage as Model<DreamUsageDoc>) ?? model<DreamUsageDoc>("DreamUsage", U);
