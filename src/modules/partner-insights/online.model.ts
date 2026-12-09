import "server-only";

/**
 * astro_online_days: seconds an astrologer was online per IST day. Filled
 * from the panel heartbeat (every 20 s) and from going offline, so it is
 * accurate to about a heartbeat. One small row per astrologer per day.
 *
 * astro_customer_notes: the astrologer's private note and tags on one of
 * their customers. Never shown to the customer or other astrologers.
 */
import { Schema, model, models, type Model } from "mongoose";

export interface OnlineDayDoc { astrologerId: string; day: string; seconds: number; updatedAt: string; expiresAt: Date }
const D = new Schema(
  {
    astrologerId: { type: String, required: true },
    day: { type: String, required: true },
    seconds: { type: Number, default: 0 },
    updatedAt: { type: String, default: "" },
    /** Kept a year and a bit (performance looks back at most 90 days). */
    expiresAt: { type: Date, required: true },
  },
  { collection: "astro_online_days", versionKey: false },
);
D.index({ astrologerId: 1, day: 1 }, { unique: true });
D.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OnlineDayModel: Model<OnlineDayDoc> = (models.AstroOnlineDay as Model<OnlineDayDoc>) ?? model<OnlineDayDoc>("AstroOnlineDay", D);

export interface CustomerNoteDoc { astrologerId: string; customerId: string; note: string; tags: string[]; updatedAt: string }
const N = new Schema(
  {
    astrologerId: { type: String, required: true },
    customerId: { type: String, required: true },
    note: { type: String, default: "" },
    tags: { type: [String], default: [] },
    updatedAt: { type: String, default: "" },
  },
  { collection: "astro_customer_notes", versionKey: false },
);
N.index({ astrologerId: 1, customerId: 1 }, { unique: true });
N.index({ astrologerId: 1, tags: 1 });
export const CustomerNoteModel: Model<CustomerNoteDoc> = (models.AstroCustomerNote as Model<CustomerNoteDoc>) ?? model<CustomerNoteDoc>("AstroCustomerNote", N);
