import "server-only";

/**
 * Customer reports (live, live comment, AI answers) and the admin review list.
 *
 * create(): one report per customer per target (a repeat just updates the
 *   reason). The server takes the snapshot itself for lives and comments, and
 *   checks that an AI reading belongs to the reporter. A live comment with
 *   AUTO_HIDE_AT different reporters is hidden at once (admin can review).
 * adminList / adminResolve: open → actioned | dismissed, with a note.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { logger } from "@/core/logger";
import { REPORT_KINDS, REPORT_REASONS, type ReportDoc, type ReportKind, type ReportReason, type ReportStatus } from "./report.model";

const AUTO_HIDE_AT = 3;

export interface ReportInput { kind: ReportKind; targetId: string; reason: ReportReason; note?: string; excerpt?: string }
export interface ReportRow {
  id: string; kind: ReportKind; targetId: string; liveId: string | null; reporterId: string; reporterName: string;
  reason: ReportReason; note: string; snapshot: ReportDoc["snapshot"]; status: ReportStatus; resolution: ReportDoc["resolution"];
  /** Reports from different customers on the same target. */
  count: number; createdAt: string;
}
export interface ReportStats { open: number; last7: number; byKind: Record<string, number> }

async function deps() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const { ReportModel } = await import("./report.model");
  return { ReportModel };
}

const clip = (s: unknown, n: number) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);

async function snapshotFor(customerId: string, input: ReportInput): Promise<Result<{ liveId: string | null; snapshot: ReportDoc["snapshot"] }>> {
  const notFound = () => fail(AppErrors.notFound("This item is no longer available"));
  if (input.kind === "live" || input.kind === "live_comment") {
    const { LiveSessionModel, LiveEventModel } = await import("@/modules/live/live.model");
    const liveId = input.kind === "live" ? input.targetId : input.targetId.split(":")[0];
    if (!/^[a-f\d]{24}$/i.test(liveId)) return notFound();
    const live = await LiveSessionModel.findById(liveId).select("title astrologerId astrologer").lean<{ title?: string; astrologerId?: string; astrologer?: { name?: string } }>();
    if (!live) return notFound();
    if (input.kind === "live") {
      return ok({ liveId, snapshot: { text: clip(live.title, 300), author: clip(live.astrologer?.name, 80), authorId: null, astrologerId: live.astrologerId ?? null } });
    }
    const seq = Number(input.targetId.split(":")[1]);
    if (!Number.isInteger(seq) || seq < 1) return notFound();
    const ev = await LiveEventModel.findOne({ liveId, seq }).select("kind by customerId name text").lean<{ kind: string; by: string; customerId?: string | null; name?: string; text?: string }>();
    if (!ev || ev.kind !== "comment") return notFound();
    if (ev.customerId && ev.customerId === customerId) return fail(AppErrors.validation("You cannot report your own comment"));
    return ok({ liveId, snapshot: { text: clip(ev.text, 500), author: clip(ev.name, 80), authorId: ev.customerId ?? null, astrologerId: ev.by === "astrologer" ? live.astrologerId ?? null : null } });
  }
  if (input.kind === "ai_palm" || input.kind === "ai_face") {
    // A reading kept on the phone (job already gone) is reported as "saved-<n>".
    if (/^[a-f\d]{24}$/i.test(input.targetId)) {
      const q = { _id: input.targetId, customerId };
      const job = input.kind === "ai_palm"
        ? await (await import("@/modules/palm/palm.job.model")).PalmJobModel.exists(q)
        : await (await import("@/modules/face/face.model")).FaceJobModel.exists(q);
      if (!job) return notFound();
    } else if (!/^saved-[\w-]{1,40}$/.test(input.targetId)) return notFound();
    if (!clip(input.excerpt, 10)) return fail(AppErrors.validation("Nothing to report"));
    return ok({ liveId: null, snapshot: { text: clip(input.excerpt, 1000), author: "AI", authorId: null, astrologerId: null } });
  }
  // ai_rashifal: target is the IST date of the reading.
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.targetId)) return fail(AppErrors.validation("Bad date"));
  return ok({ liveId: null, snapshot: { text: clip(input.excerpt, 1000), author: "AI", authorId: null, astrologerId: null } });
}

function toRow(d: ReportDoc, count = 1): ReportRow {
  return {
    id: String(d._id), kind: d.kind, targetId: d.targetId, liveId: d.liveId, reporterId: d.reporterId, reporterName: d.reporterName,
    reason: d.reason, note: d.note, snapshot: d.snapshot, status: d.status, resolution: d.resolution, count,
    createdAt: (d.createdAt instanceof Date ? d.createdAt : new Date(d.createdAt)).toISOString(),
  };
}

export const reportService = {
  async create(customerId: string, reporterName: string, input: ReportInput): Promise<Result<{ ok: true }>> {
    if (!REPORT_KINDS.includes(input.kind) || !REPORT_REASONS.includes(input.reason)) return fail(AppErrors.validation("Choose a reason"));
    const snap = await snapshotFor(customerId, input);
    if (!snap.ok) return snap;
    const { ReportModel } = await deps();
    await ReportModel.updateOne(
      { reporterId: customerId, kind: input.kind, targetId: input.targetId },
      {
        $set: { reason: input.reason, note: clip(input.note, 500), status: "open", resolution: null },
        $setOnInsert: { liveId: snap.value.liveId, reporterName: clip(reporterName, 80), snapshot: snap.value.snapshot },
      },
      { upsert: true },
    );

    if (input.kind === "live_comment" && snap.value.liveId) {
      const n = await ReportModel.countDocuments({ kind: "live_comment", targetId: input.targetId, status: { $ne: "dismissed" } });
      if (n >= AUTO_HIDE_AT) {
        const { liveService } = await import("@/modules/live");
        const r = await liveService.adminHide(snap.value.liveId, Number(input.targetId.split(":")[1]), `Auto (${n} reports)`);
        if (!r.ok) logger.warn("report auto-hide failed", { targetId: input.targetId, error: r.error.message });
      }
    }
    return ok({ ok: true });
  },

  async adminList(f: { status?: ReportStatus; kind?: ReportKind; before?: string }): Promise<{ stats: ReportStats | null; rows: ReportRow[]; nextBefore: string | null }> {
    const { ReportModel } = await deps();
    const q: Record<string, unknown> = {};
    if (f.status) q.status = f.status;
    if (f.kind) q.kind = f.kind;
    if (f.before) q.createdAt = { $lt: new Date(f.before) };
    const LIMIT = 40;
    const docs = await ReportModel.find(q).sort({ createdAt: -1 }).limit(LIMIT + 1).lean<ReportDoc[]>();
    const page = docs.slice(0, LIMIT);
    const counts = await ReportModel.aggregate<{ _id: { kind: string; targetId: string }; n: number }>([
      { $match: { $or: page.map((d) => ({ kind: d.kind, targetId: d.targetId })).concat([{ kind: "__none__" as ReportKind, targetId: "" }]) } },
      { $group: { _id: { kind: "$kind", targetId: "$targetId" }, n: { $sum: 1 } } },
    ]);
    const nOf = new Map(counts.map((c) => [`${c._id.kind}|${c._id.targetId}`, c.n]));
    let stats: ReportStats | null = null;
    if (!f.before) {
      const [open, last7, byKind] = await Promise.all([
        ReportModel.countDocuments({ status: "open" }),
        ReportModel.countDocuments({ createdAt: { $gte: new Date(Date.now() - 7 * 86400_000) } }),
        ReportModel.aggregate<{ _id: string; n: number }>([{ $match: { status: "open" } }, { $group: { _id: "$kind", n: { $sum: 1 } } }]),
      ]);
      stats = { open, last7, byKind: Object.fromEntries(byKind.map((k) => [k._id, k.n])) };
    }
    return {
      stats,
      rows: page.map((d) => toRow(d, nOf.get(`${d.kind}|${d.targetId}`) ?? 1)),
      nextBefore: docs.length > LIMIT ? toRow(page[page.length - 1]).createdAt : null,
    };
  },

  /** Resolve one report, or every open report on the same target (`allOnTarget`). */
  async adminResolve(id: string, status: "actioned" | "dismissed", note: string, by: string, allOnTarget: boolean): Promise<Result<{ updated: number }>> {
    if (!/^[a-f\d]{24}$/i.test(id)) return fail(AppErrors.notFound("Report not found"));
    const { ReportModel } = await deps();
    const d = await ReportModel.findById(id).lean<ReportDoc>();
    if (!d) return fail(AppErrors.notFound("Report not found"));
    const resolution = { note: clip(note, 500), by: clip(by, 80), at: new Date().toISOString() };
    const r = allOnTarget
      ? await ReportModel.updateMany({ kind: d.kind, targetId: d.targetId, status: "open" }, { $set: { status, resolution } })
      : await ReportModel.updateOne({ _id: d._id }, { $set: { status, resolution } });
    return ok({ updated: r.modifiedCount });
  },

  /** Hide the reported live comment (admin action from the report). */
  async adminHideComment(id: string, by: string): Promise<Result<{ ok: true }>> {
    if (!/^[a-f\d]{24}$/i.test(id)) return fail(AppErrors.notFound("Report not found"));
    const { ReportModel } = await deps();
    const d = await ReportModel.findById(id).lean<ReportDoc>();
    if (!d || d.kind !== "live_comment" || !d.liveId) return fail(AppErrors.validation("Only a live comment can be hidden"));
    const { liveService } = await import("@/modules/live");
    const r = await liveService.adminHide(d.liveId, Number(d.targetId.split(":")[1]), by);
    if (!r.ok) return r;
    return ok({ ok: true });
  },
};
