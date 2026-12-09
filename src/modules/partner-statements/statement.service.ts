import "server-only";

/**
 * Monthly partner statements, built from the earnings ledger and payouts of
 * one IST calendar month:
 *   consultations, gifts, Super Chat, tips, remedy commission, refunds and
 *   adjustments (gross, platform fee, net), payouts paid that month with TDS
 *   and bank reference.
 * Document type comes from admin Program settings → Partner statements:
 *   gstOnFee on + company GSTIN → tax invoice for the platform fee (GST inside
 *   the fee; CGST+SGST if the partner's state matches, else IGST)
 *   otherwise → earnings statement (not a tax invoice)
 * The partner's own GST details are saved in astro_tax_profiles.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { astroSettingsService, type PartnerInvoiceSettings } from "@/modules/astro-settings/astro-settings";

const IST = 330 * 60_000;
const FEE_TYPES = ["consultation", "gift", "super_chat", "refund"];

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  const m = await connectMongoose();
  const e = await import("@/modules/earnings/earnings.model");
  return { m, ...e };
}

export interface TaxProfile { gstRegistered: boolean; gstin: string; legalName: string; stateCode: string; address: string; updatedAt: string | null }
const EMPTY_PROFILE: TaxProfile = { gstRegistered: false, gstin: "", legalName: "", stateCode: "", address: "", updatedAt: null };

export interface StatementLine { type: string; label: string; count: number; grossPaise: number; feePaise: number; netPaise: number }
export interface MonthSummary { month: string; label: string; netPaise: number; feePaise: number; paidOutPaise: number; running: boolean }
export interface Statement {
  number: string; month: string; label: string; running: boolean; issuedAt: string;
  mode: "tax_invoice" | "statement";
  company: PartnerInvoiceSettings;
  partner: { id: string; displayName: string; legalName: string; city: string; panMasked: string | null; profile: TaxProfile };
  lines: StatementLine[];
  totals: { grossPaise: number; feePaise: number; netPaise: number };
  gst: { taxablePaise: number; cgstPaise: number; sgstPaise: number; igstPaise: number; ratePct: number; intra: boolean } | null;
  payouts: { number: string; paidAt: string; amountPaise: number; tdsPaise: number; netPaise: number; utr: string | null }[];
}

const LABEL: Record<string, string> = {
  consultation: "Consultations (chat, call, video)", gift: "Live gifts", super_chat: "Super Chat", tip: "Tips", remedy: "Remedy commission",
  remedy_reversal: "Remedy commission reversed", refund: "Refunds to customers", adjustment: "Adjustments (bonus, penalty)",
};
const ORDER = ["consultation", "gift", "super_chat", "tip", "remedy", "remedy_reversal", "refund", "adjustment"];

/** "2026-11" → [start, end) in UTC ms for that IST month. */
function monthRange(month: string): [number, number] | null {
  const m = /^(\d{4})-(\d{2})$/.exec(month);
  if (!m) return null;
  const y = Number(m[1]), mo = Number(m[2]);
  if (mo < 1 || mo > 12 || y < 2024 || y > 2100) return null;
  return [Date.UTC(y, mo - 1, 1) - IST, Date.UTC(mo === 12 ? y + 1 : y, mo === 12 ? 0 : mo, 1) - IST];
}
const monthOf = (ms: number) => new Date(ms + IST).toISOString().slice(0, 7);
const labelOf = (month: string) => new Date(`${month}-15T00:00:00Z`).toLocaleDateString("en-IN", { month: "long", year: "numeric", timeZone: "UTC" });

export const statementService = {
  async profile(astrologerId: string): Promise<TaxProfile> {
    const { m } = await M();
    const d = await m.connection.db!.collection("astro_tax_profiles").findOne({ astrologerId });
    return d ? { gstRegistered: Boolean(d.gstRegistered), gstin: String(d.gstin ?? ""), legalName: String(d.legalName ?? ""), stateCode: String(d.stateCode ?? ""), address: String(d.address ?? ""), updatedAt: d.updatedAt ? String(d.updatedAt) : null } : EMPTY_PROFILE;
  },

  async saveProfile(astrologerId: string, p: Omit<TaxProfile, "updatedAt">): Promise<Result<TaxProfile>> {
    const gstin = p.gstRegistered ? p.gstin.trim().toUpperCase() : "";
    if (p.gstRegistered) {
      const { validateGstin } = await import("./gstin");
      const v = validateGstin(gstin);
      if (!v.ok) return fail(AppErrors.validation(v.error));
    }
    const stateCode = p.gstRegistered ? gstin.slice(0, 2) : p.stateCode.trim();
    if (stateCode && !/^\d{2}$/.test(stateCode)) return fail(AppErrors.validation("Pick your state"));
    const { m } = await M();
    const doc = { astrologerId, gstRegistered: p.gstRegistered, gstin, legalName: p.legalName.trim().slice(0, 160), stateCode, address: p.address.trim().slice(0, 400), updatedAt: new Date().toISOString() };
    await m.connection.db!.collection("astro_tax_profiles").updateOne({ astrologerId }, { $set: doc }, { upsert: true });
    return ok({ gstRegistered: doc.gstRegistered, gstin, legalName: doc.legalName, stateCode, address: doc.address, updatedAt: doc.updatedAt });
  },

  /** Last 12 months that have any ledger row or payout. */
  async months(astrologerId: string): Promise<{ months: MonthSummary[]; mode: "tax_invoice" | "statement" }> {
    const { AstroLedgerModel, AstroPayoutModel } = await M();
    const cfg = (await astroSettingsService.get()).partnerInvoice;
    const now = Date.now();
    const from = new Date(monthRange(monthOf(now - 335 * 86_400_000))![0]).toISOString();
    const [ledger, payouts] = await Promise.all([
      AstroLedgerModel.find({ astrologerId, at: { $gte: from }, type: { $nin: ["payout", "payout_reversal"] } }).select("type at netPaise commissionPaise").lean<{ type: string; at: string; netPaise: number; commissionPaise: number }[]>(),
      AstroPayoutModel.find({ astrologerId, status: "paid", paidAt: { $gte: from } }).select("paidAt amountPaise").lean<{ paidAt: string; amountPaise: number }[]>(),
    ]);
    const by = new Map<string, MonthSummary>();
    const get = (month: string) => { let s = by.get(month); if (!s) { s = { month, label: labelOf(month), netPaise: 0, feePaise: 0, paidOutPaise: 0, running: month === monthOf(now) }; by.set(month, s); } return s; };
    for (const r of ledger) { const s = get(monthOf(Date.parse(r.at))); s.netPaise += r.netPaise ?? 0; if (FEE_TYPES.includes(r.type)) s.feePaise += r.commissionPaise ?? 0; }
    for (const p of payouts) get(monthOf(Date.parse(p.paidAt))).paidOutPaise += p.amountPaise ?? 0;
    return { months: [...by.values()].sort((a, b) => b.month.localeCompare(a.month)), mode: cfg.gstOnFee && cfg.gstin ? "tax_invoice" : "statement" };
  },

  async statement(astrologerId: string, month: string): Promise<Result<Statement>> {
    const range = monthRange(month);
    if (!range) return fail(AppErrors.notFound("Statement not found"));
    const now = Date.now();
    if (range[0] > now) return fail(AppErrors.notFound("Statement not found"));
    const { AstroLedgerModel, AstroPayoutModel } = await M();
    const { astrologerService } = await import("@/modules/astrologers");
    const a = await astrologerService.getInternal(astrologerId);
    if (!a) return fail(AppErrors.notFound("Account not found"));
    const cfg = (await astroSettingsService.get()).partnerInvoice;
    const [fromIso, toIso] = [new Date(range[0]).toISOString(), new Date(range[1]).toISOString()];
    const [rows, payouts, profile] = await Promise.all([
      AstroLedgerModel.find({ astrologerId, at: { $gte: fromIso, $lt: toIso }, type: { $nin: ["payout", "payout_reversal"] } }).select("type grossPaise commissionPaise netPaise").lean<{ type: string; grossPaise: number; commissionPaise: number; netPaise: number }[]>(),
      AstroPayoutModel.find({ astrologerId, status: "paid", paidAt: { $gte: fromIso, $lt: toIso } }).sort({ paidAt: 1 }).lean<{ payoutNumber: string; paidAt: string; amountPaise: number; tdsPaise: number; netPaise: number; utr: string | null }[]>(),
      this.profile(astrologerId),
    ]);
    if (!rows.length && !payouts.length) return fail(AppErrors.notFound("Nothing happened in this month"));
    const lines = new Map<string, StatementLine>();
    for (const r of rows) {
      const l = lines.get(r.type) ?? { type: r.type, label: LABEL[r.type] ?? r.type, count: 0, grossPaise: 0, feePaise: 0, netPaise: 0 };
      l.count++; l.grossPaise += r.grossPaise ?? 0; l.netPaise += r.netPaise ?? 0; if (FEE_TYPES.includes(r.type)) l.feePaise += r.commissionPaise ?? 0;
      lines.set(r.type, l);
    }
    const list = ORDER.filter((t) => lines.has(t)).map((t) => lines.get(t)!).concat([...lines.values()].filter((l) => !ORDER.includes(l.type)));
    const totals = list.reduce((s, l) => ({ grossPaise: s.grossPaise + l.grossPaise, feePaise: s.feePaise + l.feePaise, netPaise: s.netPaise + l.netPaise }), { grossPaise: 0, feePaise: 0, netPaise: 0 });
    const mode: Statement["mode"] = cfg.gstOnFee && cfg.gstin ? "tax_invoice" : "statement";
    let gst: Statement["gst"] = null;
    if (mode === "tax_invoice" && totals.feePaise > 0) {
      const taxable = Math.round((totals.feePaise * 100) / (100 + cfg.feeGstPct));
      const tax = totals.feePaise - taxable;
      const intra = Boolean(profile.stateCode && cfg.stateCode && profile.stateCode === cfg.stateCode);
      gst = { taxablePaise: taxable, ratePct: cfg.feeGstPct, intra, cgstPaise: intra ? Math.floor(tax / 2) : 0, sgstPaise: intra ? tax - Math.floor(tax / 2) : 0, igstPaise: intra ? 0 : tax };
    }
    const pan = a.kyc.find((k) => k.type === "pan")?.numberMasked ?? null;
    return ok({
      number: `AUS-${month.replace("-", "")}-${astrologerId.slice(-6).toUpperCase()}`,
      month, label: labelOf(month), running: monthOf(now) === month,
      issuedAt: new Date(Math.min(now, range[1])).toISOString(),
      mode, company: cfg,
      partner: { id: astrologerId, displayName: a.displayName, legalName: profile.legalName || a.legalName || a.displayName, city: a.city ?? "", panMasked: pan, profile },
      lines: list, totals, gst,
      payouts: payouts.map((p) => ({ number: p.payoutNumber, paidAt: p.paidAt, amountPaise: p.amountPaise, tdsPaise: p.tdsPaise ?? 0, netPaise: p.netPaise, utr: p.utr })),
    });
  },
};
