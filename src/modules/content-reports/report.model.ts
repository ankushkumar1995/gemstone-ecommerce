import "server-only";

/**
 * content_reports: one row per (reporter, kind, target). Customers report a
 * live, a live comment, or an AI answer (palm, face, rashifal). Admin reviews
 * them in /admin/moderation. Dreams and Ask keep their own report flags.
 */
import { Schema, model, models, type Model } from "mongoose";

export const REPORT_KINDS = ["live", "live_comment", "ai_palm", "ai_face", "ai_rashifal"] as const;
export type ReportKind = (typeof REPORT_KINDS)[number];
export const REPORT_REASONS = ["abuse", "sexual", "hate", "spam", "scam", "self_harm", "wrong", "harmful", "other"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export type ReportStatus = "open" | "actioned" | "dismissed";

export interface ReportDoc {
  _id: unknown;
  kind: ReportKind;
  targetId: string;
  /** Live id for live and live_comment reports. */
  liveId: string | null;
  reporterId: string;
  reporterName: string;
  reason: ReportReason;
  note: string;
  /** What was reported, as it looked at report time. */
  snapshot: { text: string; author: string; authorId: string | null; astrologerId: string | null };
  status: ReportStatus;
  resolution: { note: string; by: string; at: string } | null;
  createdAt: Date;
  updatedAt: Date;
}

const S = new Schema(
  {
    kind: { type: String, required: true },
    targetId: { type: String, required: true },
    liveId: { type: String, default: null },
    reporterId: { type: String, required: true },
    reporterName: { type: String, default: "" },
    reason: { type: String, required: true },
    note: { type: String, default: "" },
    snapshot: { type: Schema.Types.Mixed, default: {} },
    status: { type: String, default: "open" },
    resolution: { type: Schema.Types.Mixed, default: null },
  },
  { collection: "content_reports", versionKey: false, timestamps: true, minimize: false },
);
S.index({ reporterId: 1, kind: 1, targetId: 1 }, { unique: true });
S.index({ status: 1, createdAt: -1 });
S.index({ kind: 1, targetId: 1 });

export const ReportModel: Model<ReportDoc> = (models.ContentReport as Model<ReportDoc>) ?? model<ReportDoc>("ContentReport", S);
