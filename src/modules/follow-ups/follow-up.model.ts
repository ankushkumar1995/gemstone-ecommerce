import "server-only";

/**
 * consult_followups  one free question per paid session (unique sessionId).
 *                    pending → replied | needs_session | expired.
 * followup_prefs     each astrologer's choice: offer it or not, and the
 *                    window (hours after the session) the customer may ask in.
 */
import { Schema, model, models, type Model } from "mongoose";

export type FollowUpStatus = "pending" | "replied" | "needs_session" | "expired";
export interface FollowUpDoc {
  _id: unknown;
  sessionId: string;
  sessionNumber: string;
  astrologerId: string;
  astrologer: { name: string; slug: string; photo: string | null };
  customerId: string;
  customerName: string;
  question: string;
  askedAt: Date;
  replyBy: Date;
  status: FollowUpStatus;
  reply: string;
  repliedAt: Date | null;
}

const F = new Schema(
  {
    sessionId: { type: String, required: true, unique: true },
    sessionNumber: { type: String, default: "" },
    astrologerId: { type: String, required: true },
    astrologer: { type: Schema.Types.Mixed, default: {} },
    customerId: { type: String, required: true },
    customerName: { type: String, default: "" },
    question: { type: String, required: true },
    askedAt: { type: Date, required: true },
    replyBy: { type: Date, required: true },
    status: { type: String, required: true },
    reply: { type: String, default: "" },
    repliedAt: { type: Date, default: null },
  },
  { collection: "consult_followups", versionKey: false },
);
F.index({ astrologerId: 1, status: 1, replyBy: 1 });
F.index({ astrologerId: 1, askedAt: -1 });
F.index({ customerId: 1, askedAt: -1 });
F.index({ status: 1, replyBy: 1 });
export const FollowUpModel: Model<FollowUpDoc> = (models.ConsultFollowUp as Model<FollowUpDoc>) ?? model<FollowUpDoc>("ConsultFollowUp", F);

export interface FollowUpPrefsDoc { astrologerId: string; offer: boolean; windowHours: 24 | 48 | 72; updatedAt: string }
const P = new Schema(
  { astrologerId: { type: String, required: true, unique: true }, offer: { type: Boolean, default: true }, windowHours: { type: Number, default: 48 }, updatedAt: { type: String, default: "" } },
  { collection: "followup_prefs", versionKey: false },
);
export const FollowUpPrefsModel: Model<FollowUpPrefsDoc> = (models.FollowUpPrefs as Model<FollowUpPrefsDoc>) ?? model<FollowUpPrefsDoc>("FollowUpPrefs", P);
