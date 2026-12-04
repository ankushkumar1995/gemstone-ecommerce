import "server-only";
/**
 * face_jobs   one face reading being made in the background. Holds only the
 *             marks and the reading text as they are ready (never the photo).
 *             The app polls it. Rows expire after 6 hours.
 * face_usage  readings per person per IST day (the daily limit). Only a count.
 */
import { Schema, deleteModel, model, models, type Model } from "mongoose";

export type FaceJobStatus = "marking" | "reading" | "done" | "rejected" | "failed";
export interface FaceJobDoc {
  _id: unknown;
  customerId: string;
  status: FaceJobStatus;
  lang: string;
  marks: unknown;
  parts: Record<string, unknown>;
  error: { message: string; reason: string; problem?: string } | null;
  counted: boolean;
  createdAt: Date;
  updatedAt: Date;
  expiresAt: Date;
}
const J = new Schema<FaceJobDoc>(
  {
    customerId: { type: String, required: true },
    status: { type: String, required: true },
    lang: { type: String, default: "en" },
    marks: { type: Schema.Types.Mixed, default: null },
    parts: { type: Schema.Types.Mixed, default: {} },
    error: { type: Schema.Types.Mixed, default: null },
    counted: { type: Boolean, default: false },
    expiresAt: { type: Date, required: true },
  },
  { collection: "face_jobs", versionKey: false, timestamps: true, minimize: false },
);
J.index({ customerId: 1, createdAt: -1 });
J.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export interface FaceUsageDoc { key: string; count: number; expiresAt: Date }
const U = new Schema<FaceUsageDoc>(
  { key: { type: String, required: true, unique: true }, count: { type: Number, default: 0 }, expiresAt: { type: Date, required: true } },
  { collection: "face_usage", versionKey: false },
);
U.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

if (process.env.NODE_ENV !== "production" && models.FaceJob) deleteModel("FaceJob");
if (process.env.NODE_ENV !== "production" && models.FaceUsage) deleteModel("FaceUsage");
export const FaceJobModel: Model<FaceJobDoc> = (models.FaceJob as Model<FaceJobDoc>) ?? model<FaceJobDoc>("FaceJob", J);
export const FaceUsageModel: Model<FaceUsageDoc> = (models.FaceUsage as Model<FaceUsageDoc>) ?? model<FaceUsageDoc>("FaceUsage", U);
