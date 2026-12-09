import "server-only";

/**
 * Partner account health. Admins give warnings, strikes and penalties with a
 * reason; partners see everything on Account health and can appeal a strike
 * or penalty once, within `health.appealDays`. Admins decide appeals (the
 * reason is shown to the partner). A penalty is a negative earnings
 * adjustment; withdrawing it or accepting its appeal pays it back. Both
 * money moves are idempotent (ledger keys per strike).
 * Complaints shown to the partner are the customers' session reports and
 * reports on their lives, without the customer's name.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { logger } from "@/core/logger";
import { auditService } from "@/modules/audit";
import { astroSettingsService, type HealthSettings } from "@/modules/astro-settings/astro-settings";
import type { AppealStatus, HealthDoc, HealthKind } from "./health.model";

const DAY = 86_400_000;

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  const m = await connectMongoose();
  const [h, c] = await Promise.all([import("./health.model"), import("@/modules/consultations/consult.model")]);
  return { m, ...h, ...c };
}

export interface HealthItemView {
  id: string; kind: HealthKind; title: string; detail: string; sessionNumber: string; amountPaise: number;
  issuedAt: string; expiresAt: string | null; active: boolean; withdrawn: { at: string; reason: string } | null;
  appeal: { text: string; at: string; status: AppealStatus; decision: string; decidedAt: string | null } | null;
  canAppeal: boolean; appealUntil: string | null;
}
export type AdminHealthItemView = HealthItemView & { astrologerId: string; astrologerName: string; by: string; appealDecidedBy: string };
export interface PartnerHealth {
  items: HealthItemView[];
  stats: { activeStrikes: number; warnings30d: number; deducted30dPaise: number; blocked: number };
  complaints: { sessionNumber: string; reason: string; at: string; source: "session" | "live" }[];
  filed: { sessionNumber: string; reason: string; at: string }[];
  rules: HealthSettings;
}

function isActive(d: HealthDoc, now: number): boolean {
  if (d.withdrawn) return false;
  if (d.kind === "strike") return !d.expiresAt || d.expiresAt.getTime() > now;
  return true;
}
function viewOf(d: HealthDoc, rules: HealthSettings, now = Date.now()): HealthItemView {
  const appealUntil = d.kind === "warning" ? null : new Date(d.issuedAt.getTime() + rules.appealDays * DAY);
  return {
    id: String(d._id), kind: d.kind, title: d.title, detail: d.detail, sessionNumber: d.sessionNumber, amountPaise: d.amountPaise,
    issuedAt: d.issuedAt.toISOString(), expiresAt: d.expiresAt ? d.expiresAt.toISOString() : null, active: isActive(d, now),
    withdrawn: d.withdrawn ? { at: new Date(d.withdrawn.at).toISOString(), reason: d.withdrawn.reason } : null,
    appeal: d.appeal ? { text: d.appeal.text, at: new Date(d.appeal.at).toISOString(), status: d.appeal.status, decision: d.appeal.decision, decidedAt: d.appeal.decidedAt ? new Date(d.appeal.decidedAt).toISOString() : null } : null,
    canAppeal: Boolean(appealUntil && !d.appeal && !d.withdrawn && appealUntil.getTime() > now),
    appealUntil: appealUntil ? appealUntil.toISOString() : null,
  };
}
const adminView = (d: HealthDoc, rules: HealthSettings): AdminHealthItemView => ({ ...viewOf(d, rules), astrologerId: d.astrologerId, astrologerName: d.astrologerName, by: d.by, appealDecidedBy: d.appeal?.decidedBy ?? "" });

async function notify(astrologerId: string, title: string, body: string) {
  const { notifyPartner } = await import("@/modules/partner-notices");
  await notifyPartner(astrologerId, { kind: "health", title, body, link: "/astrologer/health" });
}
async function payBack(d: HealthDoc, by: string, why: string) {
  if (d.kind !== "penalty" || d.amountPaise <= 0) return;
  const { earningsService } = await import("@/modules/earnings");
  const r = await earningsService.adjust(d.astrologerId, d.amountPaise, `Penalty returned: ${d.title} (${why})`, `penalty-back:${String(d._id)}`, by);
  if (!r.ok) logger.error("penalty pay-back failed", { id: String(d._id), error: r.error.message });
}

export const healthService = {
  async forPartner(astrologerId: string): Promise<PartnerHealth> {
    const { HealthModel, ConsultSessionModel, ConsultBlockModel, m } = await M();
    const rules = (await astroSettingsService.get()).health;
    const now = Date.now();
    const yearAgo = new Date(now - 365 * DAY);
    const d90 = new Date(now - 90 * DAY).toISOString();
    const [docs, sessions, blocked, liveReports] = await Promise.all([
      HealthModel.find({ astrologerId, $or: [{ issuedAt: { $gte: yearAgo } }, { kind: "strike", withdrawn: null, expiresAt: { $gt: new Date(now) } }] }).sort({ issuedAt: -1 }).limit(200).lean<HealthDoc[]>(),
      ConsultSessionModel.find({ astrologerId, requestedAt: { $gte: d90 }, "reports.0": { $exists: true } }).select("sessionNumber reports").sort({ requestedAt: -1 }).limit(200).lean<{ sessionNumber: string; reports: { by: string; reason: string; at: string }[] }[]>(),
      ConsultBlockModel.countDocuments({ astrologerId }),
      m.connection.db!.collection("content_reports").find({ "snapshot.astrologerId": astrologerId, createdAt: { $gte: new Date(now - 90 * DAY) } }).project({ reason: 1, createdAt: 1, kind: 1 }).sort({ createdAt: -1 }).limit(100).toArray(),
    ]);
    const items = docs.map((d) => viewOf(d, rules, now));
    const complaints: PartnerHealth["complaints"] = [];
    const filed: PartnerHealth["filed"] = [];
    for (const s of sessions) for (const r of s.reports ?? []) {
      if (r.by === "customer") complaints.push({ sessionNumber: s.sessionNumber, reason: r.reason, at: r.at, source: "session" });
      else if (r.by === "astrologer") filed.push({ sessionNumber: s.sessionNumber, reason: r.reason, at: r.at });
    }
    for (const r of liveReports) complaints.push({ sessionNumber: r.kind === "live" ? "Live" : "Live comment", reason: String(r.reason ?? ""), at: new Date(r.createdAt as Date).toISOString(), source: "live" });
    complaints.sort((a, b) => Date.parse(b.at) - Date.parse(a.at));
    const d30 = now - 30 * DAY;
    return {
      items,
      stats: {
        activeStrikes: items.filter((i) => i.kind === "strike" && i.active).length,
        warnings30d: items.filter((i) => i.kind === "warning" && Date.parse(i.issuedAt) >= d30).length,
        deducted30dPaise: items.filter((i) => i.kind === "penalty" && i.active && Date.parse(i.issuedAt) >= d30).reduce((a, i) => a + i.amountPaise, 0),
        blocked,
      },
      complaints: complaints.slice(0, 50),
      filed: filed.slice(0, 50),
      rules,
    };
  },

  async appeal(astrologerId: string, id: string, text: string): Promise<Result<{ item: HealthItemView }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Not found"));
    const rules = (await astroSettingsService.get()).health;
    const t = text.trim();
    if (t.length < rules.appealMinChars) return fail(AppErrors.validation(`Write at least ${rules.appealMinChars} characters`));
    const { HealthModel } = await M();
    const cur = await HealthModel.findOne({ _id: id, astrologerId }).lean<HealthDoc>();
    if (!cur) return fail(AppErrors.notFound("Not found"));
    const v = viewOf(cur, rules);
    if (!v.canAppeal) return fail(AppErrors.conflict(cur.kind === "warning" ? "Warnings cannot be appealed." : cur.appeal ? "You already appealed this." : "The appeal window has closed."));
    const d = await HealthModel.findOneAndUpdate({ _id: id, astrologerId, appeal: null, withdrawn: null }, { $set: { appeal: { text: t.slice(0, 1000), at: new Date(), status: "pending", decision: "", decidedBy: "", decidedAt: null } } }, { returnDocument: "after" }).lean<HealthDoc>();
    if (!d) return fail(AppErrors.conflict("You already appealed this."));
    await auditService.record({ action: "update", entity: "astrologer", entityId: astrologerId, entityLabel: d.astrologerName, summary: `Appealed ${d.kind}: ${d.title}`, actor: "Astrologer" }).catch(() => undefined);
    return ok({ item: viewOf(d, rules) });
  },

  /* ---------- admin ---------- */

  async adminList(f: { view?: "all" | "appeals" | "active"; astrologerId?: string; before?: string }): Promise<{ items: AdminHealthItemView[]; nextBefore: string | null; pendingAppeals: number }> {
    const { HealthModel } = await M();
    const rules = (await astroSettingsService.get()).health;
    const q: Record<string, unknown> = {};
    if (f.astrologerId) q.astrologerId = f.astrologerId;
    if (f.view === "appeals") q["appeal.status"] = "pending";
    if (f.view === "active") Object.assign(q, { withdrawn: null, $or: [{ kind: { $ne: "strike" } }, { expiresAt: { $gt: new Date() } }] });
    if (f.before && !Number.isNaN(Date.parse(f.before))) q.issuedAt = { $lt: new Date(f.before) };
    const rows = await HealthModel.find(q).sort(f.view === "appeals" ? { "appeal.at": 1 } : { issuedAt: -1 }).limit(51).lean<HealthDoc[]>();
    const page = rows.slice(0, 50);
    return {
      items: page.map((d) => adminView(d, rules)),
      nextBefore: rows.length > 50 && f.view !== "appeals" ? page[page.length - 1].issuedAt.toISOString() : null,
      pendingAppeals: await HealthModel.countDocuments({ "appeal.status": "pending" }),
    };
  },

  async adminIssue(input: { astrologerId: string; kind: HealthKind; title: string; detail: string; sessionNumber?: string; amountPaise?: number }, by: string): Promise<Result<{ item: AdminHealthItemView }>> {
    const { astrologerService } = await import("@/modules/astrologers");
    const a = await astrologerService.getInternal(input.astrologerId);
    if (!a) return fail(AppErrors.notFound("Astrologer not found"));
    const rules = (await astroSettingsService.get()).health;
    const amount = input.kind === "penalty" ? Math.round(input.amountPaise ?? 0) : 0;
    if (input.kind === "penalty" && (amount < 100 || amount > 10_000_000)) return fail(AppErrors.validation("Enter a penalty between ₹1 and ₹1,00,000"));
    const { HealthModel, ConsultSessionModel } = await M();
    const sessionNumber = (input.sessionNumber ?? "").trim();
    if (sessionNumber && !(await ConsultSessionModel.exists({ sessionNumber, astrologerId: input.astrologerId }))) return fail(AppErrors.validation("That session number is not one of this astrologer's sessions"));
    const now = new Date();
    const created = await HealthModel.create({
      astrologerId: input.astrologerId, astrologerName: a.displayName, kind: input.kind, title: input.title.trim().slice(0, 120), detail: input.detail.trim().slice(0, 1000),
      sessionNumber, amountPaise: amount, issuedAt: now, expiresAt: input.kind === "strike" ? new Date(now.getTime() + rules.strikeDays * DAY) : null,
      by, withdrawn: null, appeal: null,
    });
    const d = created.toObject() as HealthDoc;
    if (d.kind === "penalty") {
      const { earningsService } = await import("@/modules/earnings");
      const r = await earningsService.adjust(d.astrologerId, -amount, `Penalty: ${d.title}`, `penalty:${String(d._id)}`, by);
      if (!r.ok) { await HealthModel.deleteOne({ _id: d._id }); return fail(r.error); }
    }
    await auditService.record({ action: "update", entity: "astrologer", entityId: d.astrologerId, entityLabel: a.displayName, summary: `Gave a ${d.kind}: ${d.title}`, actor: by }).catch(() => undefined);
    await notify(d.astrologerId, d.kind === "warning" ? "You got a warning" : d.kind === "strike" ? "You got a strike" : "A penalty was applied", `${d.title}. See Account health for the reason${d.kind === "warning" ? "" : ` and to appeal within ${rules.appealDays} days`}.`);
    return ok({ item: adminView(d, rules) });
  },

  async adminDecide(id: string, accept: boolean, decision: string, by: string): Promise<Result<{ item: AdminHealthItemView }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Not found"));
    if (decision.trim().length < 5) return fail(AppErrors.validation("Write the reason for your decision (the partner sees it)"));
    const { HealthModel } = await M();
    const rules = (await astroSettingsService.get()).health;
    const now = new Date();
    const d = await HealthModel.findOneAndUpdate(
      { _id: id, "appeal.status": "pending" },
      { $set: { "appeal.status": accept ? "accepted" : "rejected", "appeal.decision": decision.trim().slice(0, 500), "appeal.decidedBy": by, "appeal.decidedAt": now, ...(accept ? { withdrawn: { at: now, by, reason: "Appeal accepted" } } : {}) } },
      { returnDocument: "after" },
    ).lean<HealthDoc>();
    if (!d) return fail(AppErrors.conflict("This appeal is already decided."));
    if (accept) await payBack(d, by, "appeal accepted");
    await auditService.record({ action: "update", entity: "astrologer", entityId: d.astrologerId, entityLabel: d.astrologerName, summary: `Appeal ${accept ? "accepted" : "rejected"}: ${d.title}`, actor: by }).catch(() => undefined);
    await notify(d.astrologerId, accept ? "Your appeal was accepted" : "Your appeal was not accepted", `${d.title}: ${decision.trim()}`);
    return ok({ item: adminView(d, rules) });
  },

  async adminWithdraw(id: string, reason: string, by: string): Promise<Result<{ item: AdminHealthItemView }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Not found"));
    if (reason.trim().length < 5) return fail(AppErrors.validation("Say why (at least 5 characters)"));
    const { HealthModel } = await M();
    const rules = (await astroSettingsService.get()).health;
    const d = await HealthModel.findOneAndUpdate({ _id: id, withdrawn: null }, { $set: { withdrawn: { at: new Date(), by, reason: reason.trim().slice(0, 300) } } }, { returnDocument: "after" }).lean<HealthDoc>();
    if (!d) return fail(AppErrors.conflict("Already withdrawn."));
    await payBack(d, by, "withdrawn");
    await auditService.record({ action: "update", entity: "astrologer", entityId: d.astrologerId, entityLabel: d.astrologerName, summary: `Withdrew ${d.kind}: ${d.title}`, actor: by }).catch(() => undefined);
    await notify(d.astrologerId, `A ${d.kind} was withdrawn`, `${d.title}: ${reason.trim()}`);
    return ok({ item: adminView(d, rules) });
  },
};
