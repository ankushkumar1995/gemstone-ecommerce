import "server-only";

/**
 * astro_strikes: warnings, strikes and penalties an admin gives an
 * astrologer, each with a reason, and at most one appeal.
 *   warning  a reminder, no effect
 *   strike   counts while active (expires after `health.strikeDays`)
 *   penalty  money taken back from earnings (ledger adjustment, idempotent);
 *            an accepted appeal pays it back
 * `withdrawn` (admin undo or accepted appeal) stops it counting.
 */
import { Schema, model, models, type Model } from "mongoose";

export type HealthKind = "warning" | "strike" | "penalty";
export type AppealStatus = "pending" | "accepted" | "rejected";
export interface HealthDoc {
  _id: unknown;
  astrologerId: string;
  astrologerName: string;
  kind: HealthKind;
  title: string;
  detail: string;
  sessionNumber: string;
  amountPaise: number;
  issuedAt: Date;
  expiresAt: Date | null;
  by: string;
  withdrawn: { at: Date; by: string; reason: string } | null;
  appeal: { text: string; at: Date; status: AppealStatus; decision: string; decidedBy: string; decidedAt: Date | null } | null;
}

const S = new Schema(
  {
    astrologerId: { type: String, required: true },
    astrologerName: { type: String, default: "" },
    kind: { type: String, required: true },
    title: { type: String, required: true },
    detail: { type: String, default: "" },
    sessionNumber: { type: String, default: "" },
    amountPaise: { type: Number, default: 0 },
    issuedAt: { type: Date, required: true },
    expiresAt: { type: Date, default: null },
    by: { type: String, default: "" },
    withdrawn: { type: Schema.Types.Mixed, default: null },
    appeal: { type: Schema.Types.Mixed, default: null },
  },
  { collection: "astro_strikes", versionKey: false, minimize: false },
);
S.index({ astrologerId: 1, issuedAt: -1 });
S.index({ "appeal.status": 1, "appeal.at": 1 });
S.index({ issuedAt: -1 });
export const HealthModel: Model<HealthDoc> = (models.AstroStrike as Model<HealthDoc>) ?? model<HealthDoc>("AstroStrike", S);
