import "server-only";

/**
 * Admin side of Ask AstroUnkle: numbers for the last 30 days, the question
 * list (with reported ones first to check), review and delete.
 */
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { askSettingsService } from "./ask.settings";
import type { AskAnswer, AskQuestionDoc, AskStatus } from "./ask.model";

export interface AskAdminRow {
  id: string;
  customerId: string;
  topic: string;
  question: string;
  status: AskStatus;
  reason: string | null;
  reply: string | null;
  answer: AskAnswer | null;
  billing: "free" | "paid" | "none";
  paidPaise: number;
  ms: number;
  report: { reason: string; note: string; at: string } | null;
  review: { status: "ok" | "bad"; note: string; by: string; at: string } | null;
  handoff: { astrologerId: string; at: string } | null;
  createdAt: string;
}

export interface AskAdminStats {
  days: number;
  total: number;
  byStatus: Record<string, number>;
  byReason: Record<string, number>;
  byTopic: Record<string, number>;
  free: number;
  paid: number;
  paidPaise: number;
  today: number;
  dailyCap: number;
  handoffs: number;
  /** Answered, then started a chat with any astrologer within 24 hours. */
  chatsAfter: number;
  reportsOpen: number;
  estCostPaise: number;
  avgMs: number;
}

async function db() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./ask.model");
}

const row = (d: AskQuestionDoc): AskAdminRow => ({
  id: String(d._id), customerId: d.customerId, topic: d.topic, question: d.question, status: d.status, reason: d.reason, reply: d.reply, answer: d.answer,
  billing: d.billing, paidPaise: d.paidPaise, ms: d.ms, report: d.report, review: d.review, handoff: d.handoff, createdAt: new Date(d.createdAt).toISOString(),
});

export const askAdmin = {
  async stats(days = 30): Promise<AskAdminStats> {
    const { AskQuestionModel } = await db();
    const s = await askSettingsService.get();
    const since = new Date(Date.now() - days * 86_400_000);
    const istMidnight = new Date(Math.floor((Date.now() + 330 * 60_000) / 86_400_000) * 86_400_000 - 330 * 60_000);
    const [agg, today, reportsOpen, handed] = await Promise.all([
      AskQuestionModel.aggregate<{ _id: null; total: number; statuses: string[]; reasons: (string | null)[]; topics: string[]; free: number; paid: number; paidPaise: number; ms: number; answered: number }>([
        { $match: { createdAt: { $gte: since } } },
        { $group: {
          _id: null, total: { $sum: 1 }, statuses: { $push: "$status" }, reasons: { $push: "$reason" }, topics: { $push: "$topic" },
          free: { $sum: { $cond: [{ $eq: ["$billing", "free"] }, 1, 0] } }, paid: { $sum: { $cond: [{ $eq: ["$billing", "paid"] }, 1, 0] } },
          paidPaise: { $sum: "$paidPaise" }, ms: { $sum: { $cond: [{ $eq: ["$status", "answered"] }, "$ms", 0] } }, answered: { $sum: { $cond: [{ $eq: ["$status", "answered"] }, 1, 0] } },
        } },
      ]),
      AskQuestionModel.countDocuments({ createdAt: { $gte: istMidnight }, status: "answered" }),
      AskQuestionModel.countDocuments({ report: { $ne: null }, review: null }),
      AskQuestionModel.find({ createdAt: { $gte: since }, status: "answered" }).select("customerId createdAt handoff").sort({ createdAt: -1 }).limit(3000).lean<Pick<AskQuestionDoc, "customerId" | "createdAt" | "handoff">[]>(),
    ]);
    const a = agg[0];
    const count = (xs: (string | null)[] = []) => xs.reduce<Record<string, number>>((m, x) => { if (x) m[x] = (m[x] ?? 0) + 1; return m; }, {});
    // Chats started within 24 h of an answer (one per answer).
    let chatsAfter = 0;
    if (handed.length) {
      const { ConsultSessionModel } = await import("@/modules/consultations/consult.model");
      const ids = [...new Set(handed.map((h) => h.customerId))];
      const sessions = await ConsultSessionModel.find({ customerId: { $in: ids }, requestedAt: { $gte: since.toISOString() } }).select("customerId requestedAt").lean<{ customerId: string; requestedAt: string }[]>();
      const by = new Map<string, number[]>();
      for (const x of sessions) { const t = Date.parse(x.requestedAt); if (!by.has(x.customerId)) by.set(x.customerId, []); by.get(x.customerId)!.push(t); }
      for (const h of handed) {
        const t0 = new Date(h.createdAt).getTime();
        if ((by.get(h.customerId) ?? []).some((t) => t >= t0 && t <= t0 + 86_400_000)) chatsAfter++;
      }
    }
    const byStatus = count(a?.statuses);
    return {
      days, total: a?.total ?? 0, byStatus, byReason: count((a?.reasons ?? []).filter((r) => r && r !== "crisis")), byTopic: count(a?.topics),
      free: a?.free ?? 0, paid: a?.paid ?? 0, paidPaise: a?.paidPaise ?? 0, today, dailyCap: s.dailyGlobalCap,
      handoffs: handed.filter((h) => h.handoff).length, chatsAfter, reportsOpen,
      estCostPaise: (byStatus.answered ?? 0) * s.costPerAnswerPaise + ((byStatus.blocked ?? 0) + (byStatus.unclear ?? 0) + (byStatus.failed ?? 0)) * Math.round(s.costPerAnswerPaise / 3),
      avgMs: a?.answered ? Math.round(a.ms / a.answered) : 0,
    };
  },

  async list(f: { status?: string; reported?: boolean; topic?: string; customerId?: string; before?: string }): Promise<{ rows: AskAdminRow[]; nextBefore: string | null }> {
    const { AskQuestionModel } = await db();
    const q: Record<string, unknown> = {};
    if (f.status) q.status = f.status;
    if (f.topic) q.topic = f.topic;
    if (f.customerId) q.customerId = f.customerId;
    if (f.reported) { q.report = { $ne: null }; q.review = null; }
    if (f.before && !Number.isNaN(Date.parse(f.before))) q.createdAt = { $lt: new Date(f.before) };
    const docs = await AskQuestionModel.find(q).sort({ createdAt: -1 }).limit(51).lean<AskQuestionDoc[]>();
    const rows = docs.slice(0, 50).map(row);
    return { rows, nextBefore: docs.length > 50 ? rows[rows.length - 1].createdAt : null };
  },

  async review(id: string, status: "ok" | "bad", note: string, by: string): Promise<Result<AskAdminRow>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Question not found"));
    const { AskQuestionModel } = await db();
    const s = await askSettingsService.get();
    const d = await AskQuestionModel.findOneAndUpdate(
      { _id: id },
      // Reviewed: the normal keep-period starts again.
      { $set: { review: { status, note: note.slice(0, 300), by, at: new Date().toISOString() }, expiresAt: new Date(Date.now() + Math.max(1, s.storeDays) * 86_400_000) } },
      { returnDocument: "after" },
    ).lean<AskQuestionDoc>();
    return d ? ok(row(d)) : fail(AppErrors.notFound("Question not found"));
  },

  async remove(id: string): Promise<Result<{ ok: true }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Question not found"));
    const { AskQuestionModel } = await db();
    const r = await AskQuestionModel.deleteOne({ _id: id });
    return r.deletedCount ? ok({ ok: true }) : fail(AppErrors.notFound("Question not found"));
  },
};
