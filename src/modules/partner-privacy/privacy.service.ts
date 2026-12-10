import "server-only";

/**
 * Partner data rights (DPDP Act 2023).
 *
 * Consents   optional only (marketing email, WhatsApp, research), off until the
 *            partner turns them on; every change is logged with its time.
 * Export     quick: account, KYC status (no files), payout (masked), agreements,
 *            consents, settings, blocks, strikes, referrals.
 *            full: quick + sessions, your own chat messages (customer messages
 *            are counted, not copied: they are the customer's data), ledger,
 *            payouts, follow-ups, lives, appointments, your private notes.
 *            One full archive per `fullExportEveryDays`. Both are real JSON files.
 * Deletion   password + type DELETE; refused while online in a session or live.
 *            Profile is taken offline and deactivated at once; the request goes
 *            to admin (Partner Deletions). Cancel any time in the grace period
 *            (the profile goes back for review). After the grace period an admin
 *            completes it once the balance is paid out: the account is removed,
 *            sign-in stops, notes / codes / prefs are erased; tax, payout and
 *            session records stay as the law requires.
 * Rules: admin Program settings → Partner data and privacy.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { verifyPassword } from "@/core/password";
import { auditService } from "@/modules/audit";
import { astroSettingsService, type PartnerPrivacySettings } from "@/modules/astro-settings/astro-settings";
import type { ConsentDoc, DeletionDoc, DeletionStatus } from "./privacy.model";

const DAY = 86_400_000;
const SYSTEM = { name: "Astrologer", kind: "self" as const };

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  const m = await connectMongoose();
  const p = await import("./privacy.model");
  return { db: m.connection.db!, ...p };
}

export interface Consents { marketing: boolean; whatsapp: boolean; research: boolean; updatedAt: string | null }
export interface DeletionView { id: string; status: DeletionStatus; reason: string; note: string; requestedAt: string; scheduledFor: string; closedAt: string | null; adminNote: string }
export type AdminDeletionView = DeletionView & { astrologerId: string; name: string; email: string; due: boolean; balance: { availablePaise: number; onHoldPaise: number; inPayoutPaise: number } | null };
export interface PrivacyState {
  consents: Consents;
  exports: { kind: "quick" | "full"; at: string; bytes: number }[];
  nextFullAt: string | null;
  deletion: DeletionView | null;
  balance: { availablePaise: number; onHoldPaise: number; inPayoutPaise: number };
  blockers: string[];
  rules: PartnerPrivacySettings;
}

const view = (d: DeletionDoc): DeletionView => ({
  id: String(d._id), status: d.status, reason: d.reason, note: d.note, requestedAt: d.requestedAt.toISOString(), scheduledFor: d.scheduledFor.toISOString(),
  closedAt: d.closedAt ? d.closedAt.toISOString() : null, adminNote: d.adminNote,
});
const first = (n: unknown) => String(n ?? "").trim().split(/\s+/)[0] || "Customer";

async function blockersOf(astrologerId: string): Promise<string[]> {
  const { db } = await M();
  const [open, live] = await Promise.all([
    db.collection("consult_sessions").countDocuments({ astrologerId, status: { $in: ["requested", "active"] } }),
    db.collection("live_sessions").countDocuments({ astrologerId, status: "live" }),
  ]);
  const out: string[] = [];
  if (open) out.push("Finish your current consultation first.");
  if (live) out.push("End your live stream first.");
  return out;
}

async function balanceOf(astrologerId: string) {
  const { earningsService } = await import("@/modules/earnings");
  const b = await earningsService.balance(astrologerId);
  return { availablePaise: b.availablePaise, onHoldPaise: b.onHoldPaise, inPayoutPaise: b.inPayoutPaise };
}

export const partnerPrivacyService = {
  async state(astrologerId: string): Promise<PrivacyState> {
    const { ConsentModel, ExportModel, DeletionModel } = await M();
    const rules = (await astroSettingsService.get()).partnerPrivacy;
    const [c, ex, del, balance, blockers] = await Promise.all([
      ConsentModel.findOne({ astrologerId }).lean<ConsentDoc>(),
      ExportModel.find({ astrologerId }).sort({ at: -1 }).limit(10).lean<{ kind: "quick" | "full"; at: Date; bytes: number }[]>(),
      DeletionModel.findOne({ astrologerId }).sort({ requestedAt: -1 }).lean<DeletionDoc>(),
      balanceOf(astrologerId),
      blockersOf(astrologerId),
    ]);
    const lastFull = ex.find((e) => e.kind === "full");
    const nextFull = lastFull && rules.fullExportEveryDays > 0 ? new Date(lastFull.at.getTime() + rules.fullExportEveryDays * DAY) : null;
    return {
      consents: { marketing: c?.marketing ?? false, whatsapp: c?.whatsapp ?? false, research: c?.research ?? false, updatedAt: c?.updatedAt ?? null },
      exports: ex.map((e) => ({ kind: e.kind, at: e.at.toISOString(), bytes: e.bytes })),
      nextFullAt: nextFull && nextFull.getTime() > Date.now() ? nextFull.toISOString() : null,
      deletion: del && del.status === "scheduled" ? view(del) : null,
      balance, blockers, rules,
    };
  },

  async setConsents(astrologerId: string, patch: Partial<Omit<Consents, "updatedAt">>): Promise<Consents> {
    const { ConsentModel } = await M();
    const at = new Date().toISOString();
    const changes = Object.entries(patch).filter(([, v]) => typeof v === "boolean").map(([k, v]) => `${k} ${v ? "on" : "off"}`);
    const set: Record<string, unknown> = { updatedAt: at };
    for (const k of ["marketing", "whatsapp", "research"] as const) if (typeof patch[k] === "boolean") set[k] = patch[k];
    const d = await ConsentModel.findOneAndUpdate(
      { astrologerId },
      { $set: set, ...(changes.length ? { $push: { log: { $each: [{ at, change: changes.join(", ") }], $slice: -100 } } } : {}) },
      { upsert: true, returnDocument: "after" },
    ).lean<ConsentDoc>();
    return { marketing: d!.marketing, whatsapp: d!.whatsapp, research: d!.research, updatedAt: d!.updatedAt };
  },

  /** Builds the export file. Full archives are rate-limited. */
  async export(astrologerId: string, kind: "quick" | "full"): Promise<Result<{ fileName: string; json: string }>> {
    const { db, ExportModel, ConsentModel } = await M();
    const rules = (await astroSettingsService.get()).partnerPrivacy;
    if (kind === "full" && rules.fullExportEveryDays > 0) {
      const last = await ExportModel.findOne({ astrologerId, kind: "full" }).sort({ at: -1 }).lean<{ at: Date }>();
      if (last && Date.now() - last.at.getTime() < rules.fullExportEveryDays * DAY) {
        return fail(AppErrors.rateLimited(`One full archive every ${rules.fullExportEveryDays} days. Next one from ${new Date(last.at.getTime() + rules.fullExportEveryDays * DAY).toLocaleDateString("en-IN", { day: "numeric", month: "short" })}.`));
      }
    }
    const { astrologerService } = await import("@/modules/astrologers");
    const self = await astrologerService.getSelf(astrologerId);
    if (!self.ok) return self;
    const { kyc, ...account } = self.value;
    const q = { astrologerId };
    const strip = { _id: 0, astrologerId: 0 } as const;
    const [agreements, consents, taxProfile, followUpPrefs, apptPrefs, blocks, strikes, referrals, refCode] = await Promise.all([
      db.collection("partner_agreement_acceptances").find(q).project({ _id: 0, astrologerId: 0, ip: 0, userAgent: 0 }).toArray(),
      ConsentModel.findOne(q).lean(),
      db.collection("astro_tax_profiles").findOne(q, { projection: strip }),
      db.collection("followup_prefs").findOne(q, { projection: strip }),
      db.collection("appointment_prefs").findOne({ $or: [q, { owner: `a:${astrologerId}` }] }, { projection: { _id: 0 } }),
      db.collection("consult_blocks").find(q).project({ _id: 0, name: 1, reason: 1, via: 1, at: 1 }).toArray(),
      db.collection("astro_strikes").find(q).project({ _id: 0, astrologerId: 0, astrologerName: 0 }).toArray(),
      db.collection("partner_referrals").find({ referrerId: astrologerId }).project({ _id: 0, refereeName: 1, status: 1, reason: 1, appliedAt: 1, approvedAt: 1, sessions: 1, bonusPaise: 1, paidAt: 1 }).toArray(),
      db.collection("partner_referral_codes").findOne(q, { projection: { _id: 0, code: 1 } }),
    ]);
    const data: Record<string, unknown> = {
      exportedAt: new Date().toISOString(),
      kind,
      notice: "Your AstroUnkle partner data. Customer names are shown by first name only. Customer messages are counted, not copied, because they are the customer's personal data. Amounts are in paise (100 paise = ₹1).",
      account: { ...account, kyc: kyc.map(({ fileKey: _k, ...d }) => { void _k; return d; }) },
      agreements, consents: consents ? { marketing: consents.marketing, whatsapp: consents.whatsapp, research: consents.research, updatedAt: consents.updatedAt, log: consents.log } : null,
      taxProfile, followUpPrefs, appointmentPrefs: apptPrefs, blockedCustomers: blocks.map((b) => ({ ...b, name: first(b.name) })),
      accountHealth: strikes, referralCode: refCode?.code ?? null, referrals,
    };
    if (kind === "full") {
      const sessions = await db.collection("consult_sessions").find(q).sort({ requestedAt: -1 }).limit(2000)
        .project({ sessionNumber: 1, channel: 1, status: 1, customer: 1, question: 1, rate: 1, requestedAt: 1, acceptedAt: 1, endedAt: 1, endReason: 1, minutesCharged: 1, freeUsed: 1, chargedPaise: 1, earningPaise: 1, rating: 1, tipPaise: 1 }).toArray();
      const ids = sessions.map((s) => String(s._id));
      const msgs = ids.length ? await db.collection("consult_messages").find({ sessionId: { $in: ids.slice(0, 500) } }).sort({ sessionId: 1, seq: 1 }).limit(50_000).project({ _id: 0, sessionId: 1, from: 1, text: 1, at: 1 }).toArray() : [];
      const bySession = new Map<string, { mine: { text: string; at: string }[]; customerMessages: number }>();
      for (const mm of msgs) {
        const k = String(mm.sessionId);
        const e = bySession.get(k) ?? { mine: [], customerMessages: 0 };
        if (mm.from === "astrologer") e.mine.push({ text: String(mm.text), at: String(mm.at) }); else if (mm.from === "customer") e.customerMessages++;
        bySession.set(k, e);
      }
      const [ledger, payouts, followUps, lives, appts, notes] = await Promise.all([
        db.collection("astro_ledger").find(q).sort({ at: -1 }).limit(20_000).project({ _id: 0, astrologerId: 0 }).toArray(),
        db.collection("astro_payouts").find(q).sort({ createdAt: -1 }).project({ _id: 0, astrologerId: 0, destination: 0, history: 0, openKey: 0 }).toArray(),
        db.collection("consult_followups").find(q).sort({ askedAt: -1 }).limit(2000).project({ _id: 0, sessionNumber: 1, customerName: 1, question: 1, reply: 1, status: 1, askedAt: 1, repliedAt: 1 }).toArray(),
        db.collection("live_sessions").find(q).sort({ createdAt: -1 }).limit(500).project({ _id: 0, liveNumber: 1, title: 1, status: 1, startedAt: 1, endedAt: 1, peakViewers: 1, uniqueViewers: 1, giftsPaise: 1, earningPaise: 1 }).toArray(),
        db.collection("consult_appointments").find(q).sort({ startAt: -1 }).limit(2000).project({ _id: 0, number: 1, customer: 1, channel: 1, minutes: 1, startAt: 1, status: 1, earningPaise: 1 }).toArray(),
        db.collection("astro_customer_notes").find(q).project({ _id: 0, note: 1, tags: 1, updatedAt: 1 }).toArray(),
      ]);
      Object.assign(data, {
        sessions: sessions.map(({ _id, customer, ...s }) => ({ ...s, customer: first((customer as { name?: string })?.name), messages: bySession.get(String(_id)) ?? null })),
        earningsLedger: ledger, payouts,
        followUps: followUps.map((f) => ({ ...f, customerName: first(f.customerName) })),
        lives,
        appointments: appts.map((a) => ({ ...a, customer: first((a.customer as { name?: string })?.name) })),
        privateNotes: notes,
      });
    }
    const json = JSON.stringify(data, null, 2);
    await ExportModel.create({ astrologerId, kind, at: new Date(), bytes: Buffer.byteLength(json) });
    await auditService.record({ action: "update", entity: "astrologer", entityId: astrologerId, entityLabel: self.value.displayName, summary: `Downloaded ${kind} data export`, actor: "Astrologer" }).catch(() => undefined);
    return ok({ fileName: `astrounkle-partner-data-${kind}-${new Date().toISOString().slice(0, 10)}.json`, json });
  },

  async requestDeletion(astrologerId: string, input: { password: string; confirm: string; reason: string; note?: string }): Promise<Result<DeletionView>> {
    if (input.confirm.trim() !== "DELETE") return fail(AppErrors.validation("Type DELETE to confirm"));
    const { getAstrologerRepository, astrologerService } = await import("@/modules/astrologers");
    const repo = getAstrologerRepository();
    const [a, auth] = await Promise.all([repo.findById(astrologerId), repo.getAuth(astrologerId)]);
    if (!a || !auth) return fail(AppErrors.notFound("Account not found"));
    if (!(await verifyPassword(input.password, auth.passwordHash))) return fail(AppErrors.validation("Password is incorrect"));
    const blockers = await blockersOf(astrologerId);
    if (blockers.length) return fail(AppErrors.conflict(blockers[0]));
    const rules = (await astroSettingsService.get()).partnerPrivacy;
    const { DeletionModel } = await M();
    const now = new Date();
    let d: DeletionDoc;
    try {
      const created = await DeletionModel.create({
        astrologerId, name: a.displayName, email: a.email, reason: input.reason.trim().slice(0, 120), note: (input.note ?? "").trim().slice(0, 500),
        requestedAt: now, scheduledFor: new Date(now.getTime() + rules.deletionGraceDays * DAY), status: "scheduled", previousStatus: a.status, closedAt: null, closedBy: "", adminNote: "",
      });
      d = created.toObject() as DeletionDoc;
    } catch (e) {
      if ((e as { code?: number }).code === 11000) return fail(AppErrors.conflict("A deletion is already scheduled."));
      throw e;
    }
    // Hide at once: offline + deactivated (approved partners), no new requests.
    await astrologerService.forceOffline(astrologerId, "Account deletion requested", SYSTEM).catch(() => undefined);
    if (a.status === "approved") await astrologerService.changeStatus(astrologerId, "deactivated", "Account deletion requested", SYSTEM).catch(() => undefined);
    await auditService.record({ action: "update", entity: "astrologer", entityId: astrologerId, entityLabel: a.displayName, summary: `Requested account deletion (${d.reason})`, actor: "Astrologer" }).catch(() => undefined);
    return ok(view(d));
  },

  async openDeletion(astrologerId: string): Promise<Result<{ deletion: DeletionView | null }>> {
    const { DeletionModel } = await M();
    const d = await DeletionModel.findOne({ astrologerId, status: "scheduled" }).lean<DeletionDoc>();
    return ok({ deletion: d ? view(d) : null });
  },

  async cancelDeletion(astrologerId: string): Promise<Result<{ ok: true; reviewNeeded: boolean }>> {
    const { DeletionModel } = await M();
    const d = await DeletionModel.findOneAndUpdate({ astrologerId, status: "scheduled" }, { $set: { status: "cancelled", closedAt: new Date(), closedBy: "Astrologer" } }, { returnDocument: "after" }).lean<DeletionDoc>();
    if (!d) return fail(AppErrors.notFound("No deletion is scheduled"));
    const { astrologerService } = await import("@/modules/astrologers");
    const a = await astrologerService.getInternal(astrologerId);
    let reviewNeeded = false;
    if (a?.status === "deactivated" && d.previousStatus === "approved") {
      // Back to approved as it was (the system did the deactivation); review only if that is not allowed.
      const back = await astrologerService.changeStatus(astrologerId, "approved", "Deletion cancelled", { name: "System", kind: "system" });
      if (!back.ok) {
        const r = await astrologerService.changeStatus(astrologerId, "under_review", "Deletion cancelled", SYSTEM);
        reviewNeeded = r.ok;
      }
    }
    await auditService.record({ action: "update", entity: "astrologer", entityId: astrologerId, entityLabel: d.name, summary: "Cancelled account deletion", actor: "Astrologer" }).catch(() => undefined);
    return ok({ ok: true, reviewNeeded });
  },

  /* ---------- admin ---------- */

  async adminList(f: { status?: DeletionStatus }): Promise<{ items: AdminDeletionView[]; due: number; open: number }> {
    const { DeletionModel } = await M();
    const rows = await DeletionModel.find(f.status ? { status: f.status } : {}).sort({ status: -1, scheduledFor: 1 }).limit(200).lean<DeletionDoc[]>();
    const now = Date.now();
    const items = await Promise.all(rows.map(async (d) => ({
      ...view(d), astrologerId: d.astrologerId, name: d.name, email: d.email,
      due: d.status === "scheduled" && d.scheduledFor.getTime() <= now,
      balance: d.status === "scheduled" ? await balanceOf(d.astrologerId).catch(() => null) : null,
    })));
    const [due, open] = await Promise.all([DeletionModel.countDocuments({ status: "scheduled", scheduledFor: { $lte: new Date() } }), DeletionModel.countDocuments({ status: "scheduled" })]);
    return { items, due, open };
  },

  /** Complete a due request: needs a zero balance unless `force` (the admin settled it outside). */
  async adminComplete(id: string, note: string, by: string, force: boolean): Promise<Result<{ ok: true }>> {
    if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Not found"));
    const { DeletionModel, db } = await M();
    const d = await DeletionModel.findOne({ _id: id, status: "scheduled" }).lean<DeletionDoc>();
    if (!d) return fail(AppErrors.conflict("This request is not open"));
    if (d.scheduledFor.getTime() > Date.now()) return fail(AppErrors.conflict(`The grace period ends on ${d.scheduledFor.toLocaleDateString("en-IN")}`));
    const b = await balanceOf(d.astrologerId);
    if (!force && (b.availablePaise > 0 || b.onHoldPaise > 0 || b.inPayoutPaise > 0)) return fail(AppErrors.conflict("Pay out the remaining balance first (or tick 'settled outside')."));
    const { astrologerService } = await import("@/modules/astrologers");
    const r = await astrologerService.remove(d.astrologerId, { name: by, kind: "admin" });
    if (!r.ok) return r;
    const q = { astrologerId: d.astrologerId };
    await Promise.all([
      db.collection("astro_customer_notes").deleteMany(q), db.collection("followup_prefs").deleteMany(q), db.collection("partner_referral_codes").deleteMany(q),
      db.collection("astro_online_days").deleteMany(q), db.collection("astro_consents").deleteMany(q), db.collection("live_astro_prefs").deleteMany(q),
    ]);
    await DeletionModel.updateOne({ _id: d._id }, { $set: { status: "completed", closedAt: new Date(), closedBy: by, adminNote: note.trim().slice(0, 300) } });
    await auditService.record({ action: "delete", entity: "astrologer", entityId: d.astrologerId, entityLabel: d.name, summary: `Completed partner account deletion${force ? " (balance settled outside)" : ""}`, actor: by }).catch(() => undefined);
    return ok({ ok: true });
  },
};
