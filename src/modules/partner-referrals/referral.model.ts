import "server-only";

/**
 * partner_referral_codes  one code per astrologer (AU-XXXXXXXX), unique.
 * partner_referrals       one row per referred astrologer (unique refereeId):
 *   applied → approved → paid, or expired / rejected (with a reason).
 *   `bonusKey` makes the payout idempotent (ledger adjustment key).
 */
import { Schema, model, models, type Model } from "mongoose";

export interface ReferralCodeDoc { astrologerId: string; code: string; createdAt: Date }
const C = new Schema(
  { astrologerId: { type: String, required: true, unique: true }, code: { type: String, required: true, unique: true }, createdAt: { type: Date, default: () => new Date() } },
  { collection: "partner_referral_codes", versionKey: false },
);
export const PartnerReferralCodeModel: Model<ReferralCodeDoc> = (models.PartnerReferralCode as Model<ReferralCodeDoc>) ?? model<ReferralCodeDoc>("PartnerReferralCode", C);

export type PartnerReferralStatus = "applied" | "approved" | "paid" | "expired" | "rejected";
export interface PartnerReferralDoc {
  _id: unknown;
  referrerId: string;
  refereeId: string;
  refereeName: string;
  code: string;
  appliedAt: Date;
  approvedAt: Date | null;
  sessions: number;
  status: PartnerReferralStatus;
  reason: string;
  bonusPaise: number;
  paidAt: Date | null;
  checkedAt: Date | null;
}
const R = new Schema(
  {
    referrerId: { type: String, required: true },
    refereeId: { type: String, required: true, unique: true },
    refereeName: { type: String, default: "" },
    code: { type: String, required: true },
    appliedAt: { type: Date, required: true },
    approvedAt: { type: Date, default: null },
    sessions: { type: Number, default: 0 },
    status: { type: String, required: true },
    reason: { type: String, default: "" },
    bonusPaise: { type: Number, default: 0 },
    paidAt: { type: Date, default: null },
    checkedAt: { type: Date, default: null },
  },
  { collection: "partner_referrals", versionKey: false },
);
R.index({ referrerId: 1, appliedAt: -1 });
R.index({ status: 1 });
export const PartnerReferralModel: Model<PartnerReferralDoc> = (models.PartnerReferral as Model<PartnerReferralDoc>) ?? model<PartnerReferralDoc>("PartnerReferral", R);
