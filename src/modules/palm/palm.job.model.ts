import "server-only";
/**
 * palm_jobs: one palm reading being made in the background. Holds only the
 * marks and the reading text as they are ready (never the photo). The app
 * polls it. Rows expire after 6 hours.
 */
import { Schema, deleteModel, model, models, type Model } from "mongoose";

export type PalmJobStatus = "marking" | "reading" | "done" | "rejected" | "failed";
export interface PalmJobDoc {
  _id: unknown;
  customerId: string;
  status: PalmJobStatus;
  hand: "left" | "right";
  lang: string;
  marks: unknown;
  /** Parts of the reading, filled as each one is written. */
  parts: Record<string, unknown>;
  error: { message: string; reason: string; problem?: string } | null;
  counted: boolean;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}
const S = new Schema<PalmJobDoc>(
  {
    customerId: { type: String, required: true },
    status: { type: String, required: true },
    hand: { type: String, default: "right" },
    lang: { type: String, default: "en" },
    marks: { type: Schema.Types.Mixed, default: null },
    parts: { type: Schema.Types.Mixed, default: {} },
    error: { type: Schema.Types.Mixed, default: null },
    counted: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  },
  { collection: "palm_jobs", versionKey: false, timestamps: true, minimize: false },
);
S.index({ customerId: 1, createdAt: -1 });
S.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
if (process.env.NODE_ENV !== "production" && models.PalmJob) deleteModel("PalmJob");
export const PalmJobModel: Model<PalmJobDoc> = (models.PalmJob as Model<PalmJobDoc>) ?? model<PalmJobDoc>("PalmJob", S);
