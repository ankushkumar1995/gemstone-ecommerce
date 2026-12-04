import "server-only";
/**
 * Daily rashifal storage.
 *   rashifal_texts  the AI words for one set of day facts (shared, see rashifal.types.ts). Kept 8 days.
 *   rashifal_days   one row per customer per IST day they opened it (views, for the admin numbers). Kept 60 days.
 *   rashifal_prefs  the customer's morning push time and the language last used.
 *   rashifal_runs   one row per IST day: the morning job's progress and the AI writings used (cap).
 */
import { Schema, model, models, type Model } from "mongoose";
import type { DayText, RLang } from "./rashifal.types";

export interface RashifalTextDoc {
  key: string;
  date: string;
  lang: RLang;
  source: "ai" | "rules";
  text: DayText | null;
  /** Someone is writing it now (others use the written texts meanwhile). */
  lockUntil: string | null;
  /** The AI failed or the cap was reached: do not try again before this. */
  retryAfter: string | null;
  lastError: string | null;
  ms: number | null;
  expiresAt: Date;
}
const TextSchema = new Schema<RashifalTextDoc>({
  key: { type: String, required: true, unique: true },
  date: { type: String, required: true },
  lang: { type: String, required: true },
  source: { type: String, default: "rules" },
  text: { type: Schema.Types.Mixed, default: null },
  lockUntil: { type: String, default: null },
  retryAfter: { type: String, default: null },
  lastError: { type: String, default: null },
  ms: { type: Number, default: null },
  expiresAt: { type: Date, required: true },
}, { collection: "rashifal_texts", versionKey: false, timestamps: true });
TextSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
TextSchema.index({ date: 1, source: 1 });

export interface RashifalDayDoc { customerId: string; date: string; views: number; firstAt: string; lastAt: string; score: number; expiresAt: Date }
const DaySchema = new Schema<RashifalDayDoc>({
  customerId: { type: String, required: true },
  date: { type: String, required: true },
  views: { type: Number, default: 0 },
  firstAt: { type: String, required: true },
  lastAt: { type: String, required: true },
  score: { type: Number, default: 0 },
  expiresAt: { type: Date, required: true },
}, { collection: "rashifal_days", versionKey: false });
DaySchema.index({ customerId: 1, date: 1 }, { unique: true });
DaySchema.index({ date: 1 });
DaySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface RashifalPrefDoc { customerId: string; time: string | null; lang: RLang | null; updatedAt: string }
const PrefSchema = new Schema<RashifalPrefDoc>({
  customerId: { type: String, required: true, unique: true },
  time: { type: String, default: null },
  lang: { type: String, default: null },
  updatedAt: { type: String, required: true },
}, { collection: "rashifal_prefs", versionKey: false });

export interface RashifalRunDoc {
  date: string;
  /** Last customer id handled by the morning job (ascending). */
  last: string | null;
  done: boolean;
  people: number;
  queued: number;
  skipped: number;
  late: number;
  aiCalls: number;
  /** One server works on the job at a time. */
  leaseUntil: string | null;
  startedAt: string | null;
  finishedAt: string | null;
}
const RunSchema = new Schema<RashifalRunDoc>({
  date: { type: String, required: true, unique: true },
  last: { type: String, default: null },
  done: { type: Boolean, default: false },
  people: { type: Number, default: 0 },
  queued: { type: Number, default: 0 },
  skipped: { type: Number, default: 0 },
  late: { type: Number, default: 0 },
  aiCalls: { type: Number, default: 0 },
  leaseUntil: { type: String, default: null },
  startedAt: { type: String, default: null },
  finishedAt: { type: String, default: null },
}, { collection: "rashifal_runs", versionKey: false });

export const RashifalTextModel: Model<RashifalTextDoc> = (models.RashifalText as Model<RashifalTextDoc>) ?? model<RashifalTextDoc>("RashifalText", TextSchema);
export const RashifalDayModel: Model<RashifalDayDoc> = (models.RashifalDay as Model<RashifalDayDoc>) ?? model<RashifalDayDoc>("RashifalDay", DaySchema);
export const RashifalPrefModel: Model<RashifalPrefDoc> = (models.RashifalPref as Model<RashifalPrefDoc>) ?? model<RashifalPrefDoc>("RashifalPref", PrefSchema);
export const RashifalRunModel: Model<RashifalRunDoc> = (models.RashifalRun as Model<RashifalRunDoc>) ?? model<RashifalRunDoc>("RashifalRun", RunSchema);
