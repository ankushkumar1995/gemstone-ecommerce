import "server-only";

/**
 * Partner refers partner. Each astrologer has a code; a new astrologer who
 * applies with it (link ?ref=CODE or typed on the form) is linked to the
 * referrer. The referrer earns `bonus` once the new partner is approved and
 * finishes `targetSessions` paid sessions within `windowDays` of approval.
 *   • self-referral: same phone, email, PAN, bank account or UPI → rejected
 *   • at most `yearCap` bonuses per referrer per calendar year
 *   • the first valid code wins (one referral row per new partner)
 *   • the bonus is an earnings adjustment (idempotent key), normal hold applies
 * Progress is checked when the referrer or an admin opens the list, and from
 * the earnings jobs.
 * Rules: admin Program settings → Partner referrals (off by default).
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { logger } from "@/core/logger";
import { astroSettingsService, type PartnerReferralSettings } from "@/modules/astro-settings/astro-settings";
import type { PartnerReferralDoc, PartnerReferralStatus } from "./referral.model";

const DAY = 86_400_000;
const CODE_RE = /^AU-[A-Z0-9]{3,10}$/;

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const [r, c] = await Promise.all([import("./referral.model"), import("@/modules/consultations/consult.model")]);
  return { ...r, ...c };
}

export interface PartnerReferralView {
  id: string; name: string; status: PartnerReferralStatus; reason: string; appliedAt: string; approvedAt: string | null;
  sessions: number; target: number; deadline: string | null; bonusPaise: number; paidAt: string | null;
}
export type AdminReferralView = PartnerReferralView & { referrerId: string; refereeId: string; code: string };

const normCode = (c: string) => c.trim().toUpperCase().replace(/\s+/g, "");
const digits = (p: string | undefined | null) => String(p ?? "").replace(/\D/g, "").slice(-10);

function viewOf(d: PartnerReferralDoc, st: PartnerReferralSettings): PartnerReferralView {
  return {
    id: String(d._id), name: d.refereeName, status: d.status, reason: d.reason, appliedAt: d.appliedAt.toISOString(),
    approvedAt: d.approvedAt ? d.approvedAt.toISOString() : null, sessions: d.sessions, target: st.targetSessions,
    deadline: d.approvedAt ? new Date(d.approvedAt.getTime() + st.windowDays * DAY).toISOString() : null,
    bonusPaise: d.bonusPaise, paidAt: d.paidAt ? d.paidAt.toISOString() : null,
  };
}

async function sameOwner(referrerId: string, refereeId: string): Promise<string | null> {
  const { astrologerService } = await import("@/modules/astrologers");
  const [a, b] = await Promise.all([astrologerService.getInternal(referrerId), astrologerService.getInternal(refereeId)]);
  if (!a || !b) return null;
  if (digits(a.phone) && digits(a.phone) === digits(b.phone)) return "Same mobile number as the referrer";
  if (a.email && a.email.toLowerCase() === b.email.toLowerCase()) return "Same email as the referrer";
  const [pa, pb] = await Promise.all([astrologerService.payoutDestination(referrerId), astrologerService.payoutDestination(refereeId)]);
  if (pa.ok && pb.ok) {
    if (pa.value.pan && pa.value.pan === pb.value.pan) return "Same PAN as the referrer";
    if (pa.value.accountNumber && pa.value.accountNumber === pb.value.accountNumber) return "Same bank account as the referrer";
    if (pa.value.upiId && pa.value.upiId.toLowerCase() === pb.value.upiId?.toLowerCase()) return "Same UPI id as the referrer";
  }
  return null;
}

/** Re-check one referral: approval, sessions in the window, fraud, pay the bonus once. */
async function check(d: PartnerReferralDoc, st: PartnerReferralSettings): Promise<PartnerReferralDoc> {
  if (d.status === "paid" || d.status === "rejected" || d.status === "expired") return d;
  const { PartnerReferralModel, ConsultSessionModel } = await M();
  const { astrologerService } = await import("@/modules/astrologers");
  const ref = await astrologerService.getInternal(d.refereeId);
  const set: Record<string, unknown> = { checkedAt: new Date() };
  if (!ref) Object.assign(set, { status: "rejected", reason: "The new partner's account was removed" });
  else if (ref.status === "rejected") Object.assign(set, { status: "rejected", reason: "The application was not approved" });
  else {
    const approvedAt = ref.approvedAt ? new Date(ref.approvedAt) : null;
    if (approvedAt) {
      set.approvedAt = approvedAt;
      const deadline = new Date(approvedAt.getTime() + st.windowDays * DAY);
      const sessions = await ConsultSessionModel.countDocuments({ astrologerId: d.refereeId, status: "ended", acceptedAt: { $gte: approvedAt.toISOString(), $lte: deadline.toISOString() }, minutesCharged: { $gte: 1 } });
      set.sessions = sessions;
      const fraud = await sameOwner(d.referrerId, d.refereeId);
      if (fraud) Object.assign(set, { status: "rejected", reason: fraud });
      else if (sessions >= st.targetSessions) {
        const yearStart = new Date(Date.UTC(new Date().getUTCFullYear(), 0, 1));
        const paidThisYear = await PartnerReferralModel.countDocuments({ referrerId: d.referrerId, status: "paid", paidAt: { $gte: yearStart } });
        if (st.yearCap > 0 && paidThisYear >= st.yearCap) Object.assign(set, { status: "expired", reason: `Yearly limit of ${st.yearCap} referral bonuses reached` });
        else if (st.bonus > 0) {
          const { earningsService } = await import("@/modules/earnings");
          const r = await earningsService.adjust(d.referrerId, st.bonus * 100, `Referral bonus: ${d.refereeName} finished ${st.targetSessions} sessions`, `refbonus:${String(d._id)}`, "System");
          if (r.ok) {
            Object.assign(set, { status: "paid", bonusPaise: st.bonus * 100, paidAt: new Date() });
            const { notifyPartner } = await import("@/modules/partner-notices");
            await notifyPartner(d.referrerId, { kind: "referral", title: "Referral bonus earned", body: `${d.refereeName} finished ${st.targetSessions} sessions. ₹${st.bonus.toLocaleString("en-IN")} was added to your earnings.`, link: "/astrologer/referral" });
          } else logger.error("referral bonus failed", { id: String(d._id), error: r.error.message });
        } else set.status = "approved";
      } else if (Date.now() > deadline.getTime()) Object.assign(set, { status: "expired", reason: `Finished ${sessions} of ${st.targetSessions} sessions in ${st.windowDays} days` });
      else set.status = "approved";
    }
  }
  const next = await PartnerReferralModel.findOneAndUpdate({ _id: d._id, status: { $in: ["applied", "approved"] } }, { $set: set }, { returnDocument: "after" }).lean<PartnerReferralDoc>();
  return next ?? d;
}

export const partnerReferralService = {
  async codeFor(astrologerId: string, slug: string): Promise<string> {
    const { PartnerReferralCodeModel } = await M();
    const have = await PartnerReferralCodeModel.findOne({ astrologerId }).lean<{ code: string }>();
    if (have) return have.code;
    const base = `AU-${slug.replace(/[^a-z0-9]/gi, "").slice(0, 8).toUpperCase() || "PARTNER"}`;
    for (let i = 0; i < 20; i++) {
      const code = i === 0 ? base : `${base.slice(0, 9)}${Math.floor(100 + Math.random() * 900)}`;
      try {
        await PartnerReferralCodeModel.create({ astrologerId, code });
        return code;
      } catch (e) {
        if ((e as { code?: number }).code !== 11000) throw e;
        const again = await PartnerReferralCodeModel.findOne({ astrologerId }).lean<{ code: string }>();
        if (again) return again.code;
      }
    }
    throw new Error("could not make a referral code");
  },

  /** Called after a successful apply. Never fails the apply. */
  async attach(refereeId: string, refereeName: string, rawCode: string | undefined): Promise<void> {
    try {
      if (!rawCode) return;
      const st = (await astroSettingsService.get()).partnerReferral;
      if (!st.enabled) return;
      const code = normCode(rawCode);
      if (!CODE_RE.test(code)) return;
      const { PartnerReferralCodeModel, PartnerReferralModel } = await M();
      const owner = await PartnerReferralCodeModel.findOne({ code }).lean<{ astrologerId: string }>();
      if (!owner || owner.astrologerId === refereeId) return;
      await PartnerReferralModel.updateOne(
        { refereeId },
        { $setOnInsert: { referrerId: owner.astrologerId, refereeId, refereeName: refereeName.slice(0, 80), code, appliedAt: new Date(), approvedAt: null, sessions: 0, status: "applied", reason: "", bonusPaise: 0, paidAt: null, checkedAt: null } },
        { upsert: true },
      );
    } catch (e) {
      logger.warn("referral attach failed", { refereeId, error: e instanceof Error ? e.message : String(e) });
    }
  },

  async forPartner(astrologerId: string, slug: string): Promise<{ enabled: boolean; code: string | null; rules: PartnerReferralSettings; items: PartnerReferralView[]; stats: { invited: number; inProgress: number; earnedPaise: number; possiblePaise: number } }> {
    const st = (await astroSettingsService.get()).partnerReferral;
    const { PartnerReferralModel } = await M();
    const rows = await PartnerReferralModel.find({ referrerId: astrologerId }).sort({ appliedAt: -1 }).limit(200).lean<PartnerReferralDoc[]>();
    const checked = await Promise.all(rows.map((d) => check(d, st)));
    const items = checked.map((d) => viewOf(d, st));
    return {
      enabled: st.enabled,
      code: st.enabled ? await this.codeFor(astrologerId, slug) : null,
      rules: st,
      items,
      stats: {
        invited: items.length,
        inProgress: items.filter((i) => i.status === "applied" || i.status === "approved").length,
        earnedPaise: items.reduce((a, i) => a + i.bonusPaise, 0),
        possiblePaise: items.filter((i) => i.status === "approved").length * st.bonus * 100,
      },
    };
  },

  async adminList(f: { status?: PartnerReferralStatus; before?: string }): Promise<{ items: AdminReferralView[]; nextBefore: string | null }> {
    const st = (await astroSettingsService.get()).partnerReferral;
    const { PartnerReferralModel } = await M();
    const q: Record<string, unknown> = {};
    if (f.status) q.status = f.status;
    if (f.before && !Number.isNaN(Date.parse(f.before))) q.appliedAt = { $lt: new Date(f.before) };
    const rows = await PartnerReferralModel.find(q).sort({ appliedAt: -1 }).limit(51).lean<PartnerReferralDoc[]>();
    const page = await Promise.all(rows.slice(0, 50).map((d) => check(d, st)));
    return {
      items: page.map((d) => ({ ...viewOf(d, st), referrerId: d.referrerId, refereeId: d.refereeId, code: d.code })),
      nextBefore: rows.length > 50 ? page[page.length - 1].appliedAt.toISOString() : null,
    };
  },

  /** Admin: reject a referral by hand (fraud found later). A paid bonus is not taken back here. */
  async adminReject(id: string, reason: string): Promise<Result<{ ok: true }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Not found"));
    if (reason.trim().length < 5) return fail(AppErrors.validation("Say why (at least 5 characters)"));
    const { PartnerReferralModel } = await M();
    const r = await PartnerReferralModel.updateOne({ _id: id, status: { $in: ["applied", "approved"] } }, { $set: { status: "rejected", reason: reason.trim().slice(0, 200) } });
    if (!r.modifiedCount) return fail(AppErrors.conflict("Only an open referral can be rejected"));
    return ok({ ok: true });
  },

  /** Earnings jobs: re-check open referrals (pays bonuses without anyone opening a page). */
  async sweep(limit = 200): Promise<void> {
    const st = (await astroSettingsService.get()).partnerReferral;
    if (!st.enabled) return;
    const { PartnerReferralModel } = await M();
    const rows = await PartnerReferralModel.find({ status: { $in: ["applied", "approved"] }, $or: [{ checkedAt: null }, { checkedAt: { $lt: new Date(Date.now() - 6 * 3_600_000) } }] }).limit(limit).lean<PartnerReferralDoc[]>();
    for (const d of rows) await check(d, st).catch((e) => logger.warn("referral check failed", { id: String(d._id), error: e instanceof Error ? e.message : String(e) }));
  },
};
