import "server-only";
/**
 * palm_usage: AI palm readings per person per IST day (for the daily limit).
 * Only a count is kept, never the photo or the reading. Rows expire after 2 days.
 */
import { Schema, deleteModel, model, models, type Model } from "mongoose";

export interface PalmUsageDoc { key: string; count: number; expiresAt: Date }
const S = new Schema<PalmUsageDoc>(
  { key: { type: String, required: true, unique: true }, count: { type: Number, default: 0 }, expiresAt: { type: Date, required: true } },
  { collection: "palm_usage", versionKey: false },
);
S.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
if (process.env.NODE_ENV !== "production" && models.PalmUsage) deleteModel("PalmUsage");
export const PalmUsageModel: Model<PalmUsageDoc> = (models.PalmUsage as Model<PalmUsageDoc>) ?? model<PalmUsageDoc>("PalmUsage", S);
