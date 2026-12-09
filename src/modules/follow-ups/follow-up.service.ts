import "server-only";

/**
 * Free follow-ups. After a paid session (at least `minPaidMinutes` billed) the
 * customer may ask ONE short question within the astrologer's window (24, 48
 * or 72 h after the end). The astrologer replies once within `replyHours`:
 *   reply          → status replied, push to the customer
 *   needs session  → polite note + "book a session" (does not count against them)
 *   no reply       → expired (counts against their follow-up response rate)
 * Contact details are masked both ways. A blocked customer cannot ask.
 * Rules: admin Program settings → Free follow-ups. Each astrologer can turn it
 * off or pick the window on their Free follow-ups page.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { logger } from "@/core/logger";
import { astroSettingsService, type FollowUpSettings } from "@/modules/astro-settings/astro-settings";
import { maskContacts } from "@/modules/consultations/consult.mask";
import type { FollowUpDoc, FollowUpStatus } from "./follow-up.model";

const H = 3_600_000;
const NEEDS_SESSION_NOTE = "This question needs a proper reading. Please book a session with me and I will look at it in detail. Thank you.";

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const [f, c] = await Promise.all([import("./follow-up.model"), import("@/modules/consultations/consult.model")]);
  return { ...f, ...c };
}

export interface FollowUpView {
  id: string; sessionId: string; sessionNumber: string; question: string; askedAt: string; replyBy: string;
  status: FollowUpStatus; reply: string; repliedAt: string | null;
  astrologer: { name: string; slug: string; photo: string | null };
}
/** Partner view: the customer as "First L." only. */
export type PartnerFollowUpView = Omit<FollowUpView, "astrologer"> & { customer: string };
export interface FollowUpOffer {
  can: boolean;
  reason: "OFF" | "NOT_PAID" | "NOT_ENDED" | "WINDOW_OVER" | "BLOCKED" | "ASKED" | null;
  until: string | null;
  maxChars: number;
  replyHours: number;
}
export interface FollowUpPrefs { offer: boolean; windowHours: 24 | 48 | 72 }

const short = (n: string) => { const p = n.trim().split(/\s+/); return p.length > 1 ? `${p[0]} ${p[1][0]}.` : p[0] || "Customer"; };
const view = (d: FollowUpDoc): FollowUpView => ({
  id: String(d._id), sessionId: d.sessionId, sessionNumber: d.sessionNumber, question: d.question, askedAt: d.askedAt.toISOString(), replyBy: d.replyBy.toISOString(),
  status: d.status, reply: d.reply, repliedAt: d.repliedAt ? d.repliedAt.toISOString() : null, astrologer: d.astrologer,
});
const partnerView = (d: FollowUpDoc): PartnerFollowUpView => {
  const { astrologer: _a, ...rest } = view(d);
  void _a;
  return { ...rest, customer: short(d.customerName) };
};

async function expireDue(q: Record<string, unknown>): Promise<void> {
  const { FollowUpModel } = await M();
  await FollowUpModel.updateMany({ ...q, status: "pending", replyBy: { $lte: new Date() } }, { $set: { status: "expired" } });
}

async function prefsOf(astrologerId: string, st: FollowUpSettings): Promise<FollowUpPrefs> {
  const { FollowUpPrefsModel } = await M();
  const p = await FollowUpPrefsModel.findOne({ astrologerId }).lean<{ offer: boolean; windowHours: number }>();
  const w = p?.windowHours;
  return { offer: p ? p.offer : st.defaultOffer, windowHours: w === 24 || w === 48 || w === 72 ? w : st.defaultWindowHours };
}

type SessionLite = { _id: unknown; sessionNumber: string; customerId: string; customer?: { name?: string }; astrologerId: string; astrologer?: { name?: string; slug?: string; photo?: string | null }; status: string; acceptedAt: string | null; endedAt: string | null; minutesCharged: number };

async function offerFor(customerId: string, s: SessionLite, existing: boolean): Promise<FollowUpOffer> {
  const st = (await astroSettingsService.get()).followUps;
  const base = { maxChars: st.questionMaxChars, replyHours: st.replyHours };
  const no = (reason: FollowUpOffer["reason"], until: string | null = null): FollowUpOffer => ({ can: false, reason, until, ...base });
  if (existing) return no("ASKED");
  if (!st.enabled) return no("OFF");
  if (s.status !== "ended" || !s.acceptedAt || !s.endedAt) return no("NOT_ENDED");
  if ((s.minutesCharged ?? 0) < Math.max(1, st.minPaidMinutes)) return no("NOT_PAID");
  const prefs = await prefsOf(s.astrologerId, st);
  if (!prefs.offer) return no("OFF");
  const until = new Date(Date.parse(s.endedAt) + prefs.windowHours * H).toISOString();
  if (Date.now() > Date.parse(until)) return no("WINDOW_OVER", until);
  const { ConsultBlockModel } = await M();
  if (await ConsultBlockModel.exists({ astrologerId: s.astrologerId, customerId })) return no("BLOCKED");
  return { can: true, reason: null, until, ...base };
}

export const followUpService = {
  /* ---------- customer ---------- */

  async forCustomer(customerId: string, sessionId: string): Promise<Result<{ followUp: FollowUpView | null; offer: FollowUpOffer }>> {
    if (!/^[a-f0-9]{24}$/i.test(sessionId)) return fail(AppErrors.notFound("Chat not found"));
    const { ConsultSessionModel, FollowUpModel } = await M();
    const s = await ConsultSessionModel.findOne({ _id: sessionId, customerId }).lean<SessionLite>();
    if (!s) return fail(AppErrors.notFound("Chat not found"));
    await expireDue({ sessionId });
    const f = await FollowUpModel.findOne({ sessionId }).lean<FollowUpDoc>();
    return ok({ followUp: f ? view(f) : null, offer: await offerFor(customerId, s, Boolean(f)) });
  },

  async ask(customerId: string, sessionId: string, raw: string): Promise<Result<{ followUp: FollowUpView }>> {
    if (!/^[a-f0-9]{24}$/i.test(sessionId)) return fail(AppErrors.notFound("Chat not found"));
    const { ConsultSessionModel, FollowUpModel } = await M();
    const s = await ConsultSessionModel.findOne({ _id: sessionId, customerId }).lean<SessionLite>();
    if (!s) return fail(AppErrors.notFound("Chat not found"));
    const existing = await FollowUpModel.exists({ sessionId });
    const offer = await offerFor(customerId, s, Boolean(existing));
    if (!offer.can) {
      const msg: Record<string, string> = {
        ASKED: "You already asked your free follow-up for this session.",
        OFF: "Free follow-ups are not available for this session.",
        NOT_ENDED: "You can ask a follow-up after the session ends.",
        NOT_PAID: "Free follow-ups are for paid sessions.",
        WINDOW_OVER: "The time to ask a free follow-up is over. You can book a new session.",
        BLOCKED: "This astrologer is not taking follow-ups right now.",
      };
      return fail(AppErrors.validation(msg[offer.reason ?? "OFF"], { reason: offer.reason }));
    }
    const text = raw.trim().replace(/\s+\n/g, "\n");
    if (text.length < 5) return fail(AppErrors.validation("Write your question (at least 5 characters)"));
    if (text.length > offer.maxChars) return fail(AppErrors.validation(`Keep it under ${offer.maxChars} characters`));
    const st = (await astroSettingsService.get()).followUps;
    const now = new Date();
    try {
      const created = await FollowUpModel.create({
        sessionId, sessionNumber: s.sessionNumber, astrologerId: s.astrologerId,
        astrologer: { name: s.astrologer?.name ?? "", slug: s.astrologer?.slug ?? "", photo: s.astrologer?.photo ?? null },
        customerId, customerName: s.customer?.name ?? "", question: maskContacts(text).text,
        askedAt: now, replyBy: new Date(now.getTime() + st.replyHours * H), status: "pending", reply: "", repliedAt: null,
      });
      const { notifyPartner } = await import("@/modules/partner-notices");
      await notifyPartner(s.astrologerId, { kind: "followup", title: "New free follow-up question", body: `${short(s.customer?.name ?? "")} asked after ${s.sessionNumber}. Reply within ${st.replyHours} hours.`, link: "/astrologer/follow-ups" });
      return ok({ followUp: view(created.toObject() as FollowUpDoc) });
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return fail(AppErrors.conflict("You already asked your free follow-up for this session.", { reason: "ASKED" }));
      throw e;
    }
  },

  /* ---------- astrologer ---------- */

  async prefs(astrologerId: string): Promise<{ prefs: FollowUpPrefs; rules: FollowUpSettings }> {
    const st = (await astroSettingsService.get()).followUps;
    return { prefs: await prefsOf(astrologerId, st), rules: st };
  },

  async savePrefs(astrologerId: string, p: Partial<FollowUpPrefs>): Promise<{ prefs: FollowUpPrefs; rules: FollowUpSettings }> {
    const { FollowUpPrefsModel } = await M();
    const st = (await astroSettingsService.get()).followUps;
    const cur = await prefsOf(astrologerId, st);
    await FollowUpPrefsModel.updateOne({ astrologerId }, { $set: { offer: p.offer ?? cur.offer, windowHours: p.windowHours ?? cur.windowHours, updatedAt: new Date().toISOString() } }, { upsert: true });
    return this.prefs(astrologerId);
  },

  async forAstrologer(astrologerId: string, tab: "pending" | "done" | "expired", before?: string): Promise<{ items: PartnerFollowUpView[]; nextBefore: string | null; counts: { pending: number; answered: number; expired: number; needsSession: number }; ratePct: number | null }> {
    const { FollowUpModel } = await M();
    await expireDue({ astrologerId });
    const status = tab === "pending" ? { status: "pending" } : tab === "done" ? { status: { $in: ["replied", "needs_session"] } } : { status: "expired" };
    const q: Record<string, unknown> = { astrologerId, ...status, ...(before && !Number.isNaN(Date.parse(before)) ? { askedAt: { $lt: new Date(before) } } : {}) };
    const rows = await FollowUpModel.find(q).sort(tab === "pending" ? { replyBy: 1 } : { askedAt: -1 }).limit(tab === "pending" ? 200 : 31).lean<FollowUpDoc[]>();
    const page = tab === "pending" ? rows : rows.slice(0, 30);
    const since = new Date(Date.now() - 90 * 24 * H);
    const agg = await FollowUpModel.aggregate<{ _id: string; n: number }>([{ $match: { astrologerId, $or: [{ status: "pending" }, { askedAt: { $gte: since } }] } }, { $group: { _id: "$status", n: { $sum: 1 } } }]);
    const c = Object.fromEntries(agg.map((x) => [x._id, x.n])) as Record<string, number>;
    const judged = (c.replied ?? 0) + (c.expired ?? 0);
    return {
      items: page.map(partnerView),
      nextBefore: tab !== "pending" && rows.length > 30 ? page[page.length - 1].askedAt.toISOString() : null,
      counts: { pending: c.pending ?? 0, answered: c.replied ?? 0, expired: c.expired ?? 0, needsSession: c.needs_session ?? 0 },
      ratePct: judged ? Math.round(((c.replied ?? 0) / judged) * 100) : null,
    };
  },

  async reply(astrologerId: string, id: string, input: { text?: string; needsSession?: boolean }): Promise<Result<{ followUp: PartnerFollowUpView }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Follow-up not found"));
    const st = (await astroSettingsService.get()).followUps;
    const { FollowUpModel } = await M();
    let text = NEEDS_SESSION_NOTE;
    if (!input.needsSession) {
      text = maskContacts((input.text ?? "").trim()).text;
      if (text.length < st.replyMinChars) return fail(AppErrors.validation(`Write at least ${st.replyMinChars} characters`));
      if (text.length > st.replyMaxChars) return fail(AppErrors.validation(`Keep it under ${st.replyMaxChars} characters`));
    }
    const now = new Date();
    const d = await FollowUpModel.findOneAndUpdate(
      { _id: id, astrologerId, status: "pending", replyBy: { $gt: now } },
      { $set: { status: input.needsSession ? "needs_session" : "replied", reply: text, repliedAt: now } },
      { returnDocument: "after" },
    ).lean<FollowUpDoc>();
    if (!d) {
      const cur = await FollowUpModel.findOne({ _id: id, astrologerId }).select("status").lean<{ status: string }>();
      if (!cur) return fail(AppErrors.notFound("Follow-up not found"));
      return fail(AppErrors.conflict(cur.status === "pending" ? "The time to reply is over." : "This follow-up is already answered."));
    }
    try {
      const { pushService } = await import("@/modules/push");
      await pushService.queue({
        customerId: d.customerId, key: `fu:${String(d._id)}`, group: "chat", kind: input.needsSession ? "followup_needs_session" : "followup_replied",
        title: `${d.astrologer.name} answered your question`, body: input.needsSession ? "They suggest a proper session for this. Tap to see." : text.slice(0, 120),
        url: `/chat/${d.sessionId}`, data: { sessionId: d.sessionId }, tag: `fu-${d.sessionId}`, inbox: true,
      });
    } catch (e) { logger.warn("follow-up push failed", { id, error: e instanceof Error ? e.message : String(e) }); }
    return ok({ followUp: partnerView(d) });
  },

  /** Sweep: mark overdue follow-ups expired (also done on every read). */
  async sweep(): Promise<void> { await expireDue({}); },
};
