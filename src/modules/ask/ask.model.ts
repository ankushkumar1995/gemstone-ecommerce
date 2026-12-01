import "server-only";

/**
 * Ask AstroUnkle storage.
 *   ask_questions  one row per question (any outcome). Text is kept for
 *                  `storeDays` (admin); reported rows stay until reviewed.
 *   ask_usage      counters for the free quota (per account, per phone),
 *                  paid questions per day and the daily cap for everyone.
 */
import { Schema, deleteModel, model, models, type Model } from "mongoose";

export type AskStatus = "answered" | "blocked" | "crisis" | "unclear" | "abusive" | "failed";

export interface AskAnswer {
  headline: string;
  reading: string;
  timing: string | null;
  remedy: string | null;
  whyAstrologer: string;
  followUps: string[];
}

export interface AskQuestionDoc {
  _id: unknown;
  customerId: string;
  requestId: string;
  deviceId: string;
  ip: string;
  topic: string;
  question: string;
  /** Normalised question, to return the same answer for a repeat. */
  norm: string;
  status: AskStatus;
  /** Why it was refused (blocked topic id, "abuse", "contact", "crisis", "safety", "ai_down"…). */
  reason: string | null;
  /** Reply shown when refused. */
  reply: string | null;
  answer: AskAnswer | null;
  lang: string | null;
  /** How it was paid for: free quota, wallet, or nothing (refused / failed). */
  billing: "free" | "paid" | "none";
  paidPaise: number;
  ms: number;
  report: { reason: string; note: string; at: string } | null;
  review: { status: "ok" | "bad"; note: string; by: string; at: string } | null;
  handoff: { astrologerId: string; at: string } | null;
  createdAt: Date;
  expiresAt: Date | null;
}

const Q = new Schema<AskQuestionDoc>(
  {
    customerId: { type: String, required: true },
    requestId: { type: String, required: true },
    deviceId: { type: String, default: "" },
    ip: { type: String, default: "" },
    topic: { type: String, default: "other" },
    question: { type: String, default: "" },
    norm: { type: String, default: "" },
    status: { type: String, required: true },
    reason: { type: String, default: null },
    reply: { type: String, default: null },
    answer: { type: Schema.Types.Mixed, default: null },
    lang: { type: String, default: null },
    billing: { type: String, default: "none" },
    paidPaise: { type: Number, default: 0 },
    ms: { type: Number, default: 0 },
    report: { type: Schema.Types.Mixed, default: null },
    review: { type: Schema.Types.Mixed, default: null },
    handoff: { type: Schema.Types.Mixed, default: null },
    createdAt: { type: Date, default: () => new Date() },
    expiresAt: { type: Date, default: null },
  },
  { collection: "ask_questions", versionKey: false },
);
Q.index({ customerId: 1, requestId: 1 }, { unique: true });
Q.index({ customerId: 1, createdAt: -1 });
Q.index({ createdAt: -1 });
Q.index({ status: 1, createdAt: -1 });
Q.index({ "report.at": -1 }, { sparse: true });
Q.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface AskUsageDoc { key: string; count: number; expiresAt: Date | null }
const U = new Schema<AskUsageDoc>(
  { key: { type: String, required: true, unique: true }, count: { type: Number, default: 0 }, expiresAt: { type: Date, default: null } },
  { collection: "ask_usage", versionKey: false },
);
U.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

if (process.env.NODE_ENV !== "production") {
  if (models.AskQuestion) deleteModel("AskQuestion");
  if (models.AskUsage) deleteModel("AskUsage");
}
export const AskQuestionModel: Model<AskQuestionDoc> = (models.AskQuestion as Model<AskQuestionDoc>) ?? model<AskQuestionDoc>("AskQuestion", Q);
export const AskUsageModel: Model<AskUsageDoc> = (models.AskUsage as Model<AskUsageDoc>) ?? model<AskUsageDoc>("AskUsage", U);
