import "server-only";

/**
 * Consultation engine (chat). See consult.types.ts for the lifecycle and the
 * billing rules. Every state change is a compare-and-set on `status` (and
 * `minutesCharged` for billing), so two devices, two servers, the sweep and a
 * retry can race without double-charging, double-ending or a lost update.
 */

import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { newId } from "@/core/id";
import { auditService } from "@/modules/audit";
import { astroSettingsService } from "@/modules/astro-settings";
import { astrologerService, isOnline } from "@/modules/astrologers";
import { maskContacts } from "./consult.mask";
import type { ConsultCard, ConsultChannel, ConsultMessage, ConsultRole, ConsultSession, EndReason } from "./consult.types";
import { isCall } from "./consult.types";
import { EMPTY_MEDIA, cleanupRecordings, joinToken, mediaFresh, startRecording, syncMedia, wrapUp } from "./consult.calls";

type Doc = Record<string, unknown> & { _id: unknown };

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./consult.model");
}
async function wallet() {
  const { walletService } = await import("@/modules/wallets");
  return walletService;
}

const OPEN: ConsultSession["status"][] = ["requested", "active"];
/** A customer counts as "connected" this long after their last poll. */
const PRESENT_MS = 30_000;
const TYPING_MS = 6_000;
/** The open chat screen polls every few seconds; quieter than this means the customer is away. */
const CUSTOMER_AWAY_MS = 15_000;
const nowIso = () => new Date().toISOString();
/** Calls: when LiveKit cannot be asked, a side counts as connected this long after it was last seen in the room. */
const CALL_PRESENT_MS = 15_000;
const LABEL: Record<ConsultChannel, string> = { chat: "Chat", call: "Call", video: "Video call" };
/** Until when the customer (and, on a call, both sides) were there, for billing. */
function presentUntil(s: ConsultSession, start: number, until: number): number {
  if (isCall(s.channel)) {
    if (s.media?.gapStart) return Date.parse(s.media.gapStart);
    if (mediaFresh(s)) return until + 1;
    const c = s.lastSeen.customer ? Date.parse(s.lastSeen.customer) : start;
    const a = s.lastSeen.astrologer ? Date.parse(s.lastSeen.astrologer) : start;
    return Math.max(Math.min(c, a) + CALL_PRESENT_MS, start + 1);
  }
  return s.lastSeen.customer ? Math.max(Date.parse(s.lastSeen.customer) + PRESENT_MS, start + 1) : start + 1;
}

function out(d: Doc | null): ConsultSession | null {
  if (!d) return null;
  const { _id, ...rest } = d;
  return { ...(rest as unknown as Omit<ConsultSession, "id">), id: String(_id), lastSeen: (d.lastSeen as ConsultSession["lastSeen"]) ?? {}, typing: (d.typing as ConsultSession["typing"]) ?? {}, read: (d.read as ConsultSession["read"]) ?? {}, reports: (d.reports as ConsultSession["reports"]) ?? [] };
}
const msgOut = (d: Doc): ConsultMessage => ({ id: String(d._id), seq: d.seq as number, from: d.from as ConsultMessage["from"], text: d.text as string, masked: Boolean(d.masked), at: d.at as string, ...(d.clientId ? { clientId: d.clientId as string } : {}), ...(d.card ? { card: d.card as ConsultCard } : {}) });

async function get(id: string): Promise<ConsultSession | null> {
  if (!/^[a-f0-9]{24}$/i.test(id)) return null;
  const { ConsultSessionModel } = await M();
  return out(await ConsultSessionModel.findById(id).lean<Doc>());
}

/** Compare-and-set: apply only while the session is still in `from`. */
async function cas(id: string, from: ConsultSession["status"][], set: Record<string, unknown>, extra: Record<string, unknown> = {}): Promise<ConsultSession | null> {
  const { ConsultSessionModel } = await M();
  return out(await ConsultSessionModel.findOneAndUpdate({ _id: id, status: { $in: from }, ...extra }, { $set: set, $inc: { version: 1 } }, { returnDocument: "after" }).lean<Doc>());
}

async function bumpVersion(id: string, set: Record<string, unknown>) {
  const { ConsultSessionModel } = await M();
  return out(await ConsultSessionModel.findOneAndUpdate({ _id: id }, { $set: set, $inc: { version: 1 } }, { returnDocument: "after" }).lean<Doc>());
}

async function systemMessage(s: ConsultSession, text: string): Promise<void> {
  const { ConsultSessionModel, ConsultMessageModel } = await M();
  const bumped = await ConsultSessionModel.findOneAndUpdate({ _id: s.id }, { $inc: { msgSeq: 1, version: 1 } }, { returnDocument: "after" }).lean<Doc>();
  if (!bumped) return;
  await ConsultMessageModel.create({ sessionId: s.id, seq: bumped.msgSeq as number, from: "system", text, at: nowIso() }).catch(() => undefined);
}

async function balancePaise(customerId: string): Promise<number> {
  const w = await wallet();
  const b = await w.balance(customerId);
  return b.cashPaise + b.promoPaise;
}

/** Has this customer ever had a paid / completed consultation? (first-session offer) */

function isDup(e: unknown, field: string) {
  const err = e as { code?: number; keyPattern?: Record<string, unknown>; message?: string };
  return err?.code === 11000 && (Boolean(err.keyPattern?.[field]) || String(err.message ?? "").includes(field));
}

/* ============================================================ *
 * Billing
 * ============================================================ */

/**
 * Charge every minute that has started (up to `until`) and is not charged
 * yet. Ends the session when the wallet cannot pay the next minute.
 */
async function bill(s: ConsultSession, until = Date.now()): Promise<ConsultSession> {
  if (s.status !== "active" || !s.billFrom) return s;
  // Calls: the minute clock moves on by the time both were not connected.
  const start = Date.parse(s.billFrom) + (s.pausedMs ?? 0);
  // Chat: the customer counts as present until PRESENT_MS after their last poll.
  // Call: both must be in the room (a gap stops new minutes). A minute that
  // starts at or after that moment is never charged (benefit of the doubt goes
  // to the customer). Minute 1 is always due once billing starts.
  const present = presentUntil(s, start, until);
  let cur = s;
  const before = s.minutesCharged;
  for (let guard = 0; guard < 240; guard++) {
    const k = cur.minutesCharged;
    const slotStart = start + k * 60_000;
    if (slotStart > until || slotStart >= present) break;
    const ratePaise = Math.round(cur.rate * 100);
    const prepaid = cur.prepaidMinutes ?? 0;
    // Booked session: the booked minutes are over and the customer did not choose to go on.
    if (prepaid > 0 && k >= prepaid && !cur.extend) return (await endSession(cur, "slot_over", "System", new Date(slotStart).toISOString())) ?? cur;
    let paid = 0, free = 0;
    if (k < cur.freeMinutes) free = 1;
    // Paid with the booking already: counted as charged, no wallet debit.
    else if (k < prepaid) paid = ratePaise;
    else {
      const w = await wallet();
      const r = await w.charge(cur.customerId, `consult:${cur.id}:m${k}`, ratePaise, cur.id, `${LABEL[cur.channel] ?? "Chat"} with ${cur.astrologer.name} · minute ${k + 1}`);
      if (r.status === "insufficient") return (await endSession(cur, "low_balance", "System", new Date(slotStart).toISOString())) ?? cur;
      paid = ratePaise;
    }
    const { ConsultSessionModel } = await M();
    const next = out(await ConsultSessionModel.findOneAndUpdate(
      { _id: cur.id, status: "active", minutesCharged: k },
      { $inc: { minutesCharged: 1, freeUsed: free, chargedPaise: paid, version: 1 } },
      { returnDocument: "after" },
    ).lean<Doc>());
    // Someone else counted this minute (the wallet key made the charge a no-op): re-read.
    cur = next ?? (await get(cur.id)) ?? cur;
    if (cur.status !== "active") return cur;
  }
  // Low-balance flag: less than 2 minutes of money left (free minutes count as money).
  // Re-checked only when a minute was just counted (the balance only drops then).
  if (cur.minutesCharged === before) return cur;
  // A booked session that will not go on past its minutes never runs low.
  if ((cur.prepaidMinutes ?? 0) > 0 && !cur.extend) return cur;
  const bal = await balancePaise(cur.customerId);
  const freeLeft = Math.max(0, cur.freeMinutes + (cur.prepaidMinutes ?? 0) - cur.minutesCharged);
  const low = freeLeft < 2 && bal < Math.round(cur.rate * 100) * (2 - freeLeft);
  if (low !== cur.lowBalance) {
    cur = (await bumpVersion(cur.id, { lowBalance: low })) ?? cur;
    if (low) {
      await systemMessage(cur, isCall(cur.channel) ? "Balance is low: about 2 minutes left. Recharge to keep talking." : "Balance is low: about 2 minutes left. Recharge to keep chatting.");
      try { const { pushEvents } = await import("@/modules/push"); await pushEvents.lowBalance(cur); } catch { /* best effort */ }
    }
  }
  return cur;
}

/* ============================================================ *
 * End
 * ============================================================ */

const END_TEXT: Record<EndReason, string> = {
  customer: "The customer ended the chat.", astrologer: "The astrologer ended the chat.", low_balance: "Chat ended: wallet balance ran out.",
  customer_left: "Chat ended: the customer was disconnected.", astrologer_left: "Chat ended: the astrologer was disconnected. You are not charged for time after that.",
  no_reply: "Chat ended: the astrologer did not reply in time. You were not charged.", declined: "The astrologer could not take this chat.",
  missed: "The astrologer did not respond.", cancelled: "Request cancelled.", admin: "Chat ended by AstroUnkle support.", insufficient: "Not enough wallet balance to start.",
  not_connected: "The call could not connect. You were not charged.",
  slot_over: "Your booked time is over. Thank you.",
};
/** Ends where the unused booked minutes stay with the astrologer (the customer chose to stop or left). Any other end gives them back. */
const CUSTOMER_SIDE: EndReason[] = ["customer", "customer_left", "slot_over", "low_balance"];
/** Same words for a call: "chat" becomes "call". */
function endText(reason: EndReason, channel: ConsultChannel | undefined): string {
  const t = END_TEXT[reason];
  return isCall(channel) ? t.replace(/\bchat\b/g, "call").replace(/\bChat\b/g, "Call").replace("stopped replying", "left") : t;
}

async function endSession(s: ConsultSession, reason: EndReason, actor: string, at = nowIso()): Promise<ConsultSession | null> {
  // Final bill up to now (only minutes that already started are charged).
  let cur = s;
  // Not for low balance or a used-up booking: those already come from billing (and would loop back into it).
  if (cur.status === "active" && reason !== "low_balance" && reason !== "slot_over") cur = await bill(cur, Date.parse(at));
  if (cur.status !== "active" && cur.status !== "requested") return cur;
  const status: ConsultSession["status"] = cur.status === "requested" ? (reason === "declined" ? "declined" : reason === "missed" ? "missed" : "cancelled") : "ended";
  // Booked session that really started: unused booked minutes either stay with the astrologer (customer's side) or go back.
  const prepaid = cur.prepaidMinutes ?? 0;
  let unusedRefund = 0;
  if (prepaid > 0 && status === "ended" && cur.minutesCharged > 0) {
    const unused = Math.max(0, prepaid - cur.minutesCharged) * Math.round(cur.rate * 100);
    if (unused > 0) {
      if (CUSTOMER_SIDE.includes(reason)) cur = { ...cur, chargedPaise: cur.chargedPaise + unused };
      else unusedRefund = unused;
    }
  }
  // Paid minutes after commission, plus what the platform pays for free (offer) minutes.
  const freePay = cur.freeUsed > 0 && (cur.freePayPct ?? 0) > 0
    ? cur.freeUsed * Math.floor((Math.round(cur.rate * 100) * (100 - cur.commissionPct) * (cur.freePayPct ?? 0)) / 10_000)
    : 0;
  const earning = Math.floor((cur.chargedPaise * (100 - cur.commissionPct)) / 100) + freePay;
  const done = await cas(cur.id, [cur.status], {
    status, endReason: reason, endedAt: at, openAstro: null, openCustomer: null,
    earningPaise: earning, platformPaise: cur.chargedPaise - earning,
    ...(prepaid > 0 ? { chargedPaise: cur.chargedPaise, prepaidUnusedRefundPaise: unusedRefund } : {}),
  });
  if (!done) return get(cur.id);
  await systemMessage(done, unusedRefund > 0 ? `${endText(reason, done.channel)} The unused booked minutes (₹${unusedRefund / 100}) go back to the customer's wallet.` : endText(reason, done.channel));
  // A booked session: the booking is told (completed, refund of unused minutes, or back to waiting if they never talked).
  if (done.appointmentId) {
    try {
      const { appointmentService } = await import("@/modules/appointments");
      await appointmentService.onSessionEnded({ id: done.id, appointmentId: done.appointmentId, minutesCharged: done.minutesCharged, endReason: done.endReason, prepaidUnusedRefundPaise: done.prepaidUnusedRefundPaise });
    } catch { /* the appointment sweep catches up */ }
  }
  // Calls: stop the recorder and close the room, so both phones hang up at once.
  if (isCall(done.channel)) await wrapUp(done).catch(() => undefined);
  await astrologerService.setBusy(done.astrologerId, null).catch(() => undefined);
  // The astrologer is free again: give the next person in line their turn.
  try { const { offerNext } = await import("./consult.waitlist"); await offerNext(done.astrologerId); } catch { /* the sweep retries */ }
  if (status === "ended" && done.freeUsed > 0) {
    try { const { firstChatOffer } = await import("./consult.offer"); await firstChatOffer.recordUse(done); } catch { /* eligibility also checks past sessions */ }
  }
  if (status === "ended" && done.earningPaise > 0) {
    // Earnings ledger (idempotent; the reconcile sweep also catches a miss).
    try {
      const { earningsLedger } = await import("@/modules/earnings");
      await earningsLedger.consultation({ id: done.id, sessionNumber: done.sessionNumber, astrologerId: done.astrologerId, chargedPaise: done.chargedPaise, earningPaise: done.earningPaise, endedAt: done.endedAt, customerName: done.customer.name });
    } catch { /* reconciled later */ }
  }
  if (status === "ended" && done.minutesCharged > 0) {
    const { ConsultSessionModel } = await M();
    const repeat = (await ConsultSessionModel.countDocuments({ customerId: done.customerId, astrologerId: done.astrologerId, status: "ended", minutesCharged: { $gt: 0 } })) === 2 ? 1 : 0;
    await astrologerService.bumpStats(done.astrologerId, { sessions: 1, minutes: done.minutesCharged, repeat }).catch(() => undefined);
  }
  if (status === "missed") await astrologerService.recordMissed(done.astrologerId).catch(() => undefined);
  if (actor !== "System" || done.chargedPaise > 0) {
    await auditService.record({ action: "status", entity: "consultation", entityId: done.id, entityLabel: done.sessionNumber, summary: `Chat ${done.sessionNumber} ${status} (${reason}) · ${done.minutesCharged} min · ₹${done.chargedPaise / 100}`, actor }).catch(() => undefined);
  }
  return done;
}

/* ============================================================ *
 * Sweep: timeouts, disconnects, billing for idle polls
 * ============================================================ */

async function sweepOne(s: ConsultSession): Promise<ConsultSession> {
  const st = await astroSettingsService.get();
  const now = Date.now();
  if (s.status === "requested" && Date.parse(s.expiresAt) <= now) return (await endSession(s, "missed", "System")) ?? s;
  if (s.status !== "active") return s;
  if (isCall(s.channel)) return sweepCall(s, st);
  if (!s.firstReplyAt && s.acceptedAt && Date.parse(s.acceptedAt) + st.joinTimeoutSec * 1000 <= now) return (await endSession(s, "no_reply", "System")) ?? s;
  const idle = st.idleTimeoutSec * 1000;
  const cSeen = s.lastSeen.customer ? Date.parse(s.lastSeen.customer) : Date.parse(s.acceptedAt ?? s.requestedAt);
  const aSeen = s.lastSeen.astrologer ? Date.parse(s.lastSeen.astrologer) : Date.parse(s.acceptedAt ?? s.requestedAt);
  if (now - aSeen > idle) return (await endSession(s, "astrologer_left", "System", new Date(aSeen + PRESENT_MS).toISOString())) ?? s;
  if (now - cSeen > idle) return (await endSession(s, "customer_left", "System", new Date(cSeen + PRESENT_MS).toISOString())) ?? s;
  return bill(s);
}

/**
 * A call: bring the room state up to date, start the meter / recording when
 * both are in, and end it when they never connected or a side stayed away
 * too long (at the moment it left, so the gap is never billed).
 */
async function sweepCall(s: ConsultSession, st: Awaited<ReturnType<typeof astroSettingsService.get>>, force = false): Promise<ConsultSession> {
  const r = await syncMedia(s, out, force);
  let cur = r.s;
  if (r.started) {
    const rec = st.calls.record;
    await systemMessage(cur, `Call connected. Billing has started at ₹${cur.rate}/min.${rec ? " This call is recorded for safety; only AstroUnkle support can listen to it, and only to look into a complaint." : ""}`);
    await startRecording(cur).catch(() => undefined);
    cur = (await get(cur.id)) ?? cur;
  }
  if (r.dropped) await systemMessage(cur, "The other side lost connection. Billing is paused while they reconnect.");
  if (r.resumed) await systemMessage(cur, "Reconnected. Billing continues.");
  if (cur.status !== "active") return cur;
  const now = Date.now();
  if (!cur.billFrom) {
    const from = Date.parse(cur.acceptedAt ?? cur.requestedAt);
    return now - from > st.calls.joinSec * 1000 ? (await endSession(cur, "not_connected", "System")) ?? cur : cur;
  }
  const gap = cur.media?.gapStart;
  if (gap && now - Date.parse(gap) > st.calls.reconnectSec * 1000) {
    const who = cur.media && !cur.media.customerIn ? "customer_left" : "astrologer_left";
    return (await endSession(cur, who, "System", gap)) ?? cur;
  }
  // LiveKit could not be asked for a long time: fall back to the chat rule (last seen).
  if (!mediaFresh(cur, now)) {
    const idle = st.idleTimeoutSec * 1000;
    const cSeen = cur.lastSeen.customer ? Date.parse(cur.lastSeen.customer) : Date.parse(cur.billFrom);
    const aSeen = cur.lastSeen.astrologer ? Date.parse(cur.lastSeen.astrologer) : Date.parse(cur.billFrom);
    if (now - aSeen > idle) return (await endSession(cur, "astrologer_left", "System", new Date(aSeen + CALL_PRESENT_MS).toISOString())) ?? cur;
    if (now - cSeen > idle) return (await endSession(cur, "customer_left", "System", new Date(cSeen + CALL_PRESENT_MS).toISOString())) ?? cur;
  }
  return bill(cur);
}

export async function sweepConsultations(): Promise<{ checked: number }> {
  const { ConsultSessionModel } = await M();
  const rows = await ConsultSessionModel.find({ status: { $in: OPEN } }).limit(200).lean<Doc[]>();
  for (const r of rows) { const s = out(r); if (s) await sweepOne(s).catch(() => undefined); }
  try { const { sweepWaitlists } = await import("./consult.waitlist"); await sweepWaitlists(); } catch { /* best effort */ }
  await cleanupRecordings().catch(() => 0);
  return { checked: rows.length };
}

let lastSweep = 0;
let sweeping: Promise<unknown> | null = null;
export function maybeSweepConsultations(everyMs = 10_000): void {
  if (sweeping || Date.now() - lastSweep < everyMs) return;
  lastSweep = Date.now();
  sweeping = sweepConsultations().catch(() => undefined).finally(() => { sweeping = null; });
}

/* ============================================================ *
 * Views (role-specific, safe)
 * ============================================================ */

export interface SessionView {
  id: string; sessionNumber: string; status: ConsultSession["status"]; endReason: EndReason | null; endText: string | null;
  role: ConsultRole;
  channel: ConsultChannel;
  /** Calls only: what the server sees in the room. Elapsed talk time = now - billFrom - pausedMs - (open gap). */
  call: { connected: boolean; meIn: boolean; otherIn: boolean; gapStart: string | null; pausedMs: number; recording: boolean; reconnectSec: number; joinBy: string | null } | null;
  astrologer: { id: string; name: string; photo: string | null; slug: string };
  customer: { name: string; intake: ConsultSession["intake"] | null };
  question: string;
  rate: number; freeMinutes: number; minutesCharged: number; freeUsed: number;
  /** Customer: ₹ spent. Astrologer: ₹ earned so far. */
  amountPaise: number;
  billing: "waiting_reply" | "running" | "stopped";
  billFrom: string | null;
  requestedAt: string; expiresAt: string; acceptedAt: string | null; endedAt: string | null;
  otherTyping: boolean; otherReadSeq: number; otherOnline: boolean;
  lowBalance: boolean;
  /** Customer only: wallet balance and whole minutes it still pays for. */
  balancePaise: number | null; minutesLeft: number | null;
  rating: ConsultSession["rating"];
  canRate: boolean;
  /** Tips given on this chat (customer: paid, astrologer: received). */
  tipPaise: number;
  /** Customer only: tip quick amounts (₹) while a tip can still be added, else null. */
  tipOptions: { presets: number[]; maxPaise: number } | null;
  /** Booked appointment: minutes paid with the booking, how many are left, and whether it goes on per minute after them. */
  booking: { appointmentId: string; minutes: number; left: number; extend: boolean; canExtend: boolean } | null;
  version: number; msgSeq: number;
  serverNow: string;
}

async function view(s: ConsultSession, role: ConsultRole): Promise<SessionView> {
  const other: ConsultRole = role === "customer" ? "astrologer" : "customer";
  const now = Date.now();
  const bal = role === "customer" && OPEN.includes(s.status) ? await balancePaise(s.customerId) : null;
  const ratePaise = Math.round(s.rate * 100);
  const prepaid = s.prepaidMinutes ?? 0;
  const freeLeft = Math.max(0, s.freeMinutes + prepaid - s.minutesCharged);
  const prepaidLeft = Math.max(0, prepaid - s.minutesCharged);
  // Asked only near the end of a booked session (it is a database read).
  const canExtend = role === "customer" && prepaid > 0 && !s.extend && s.status === "active" && prepaidLeft <= 5 && s.appointmentId
    ? await (await import("@/modules/appointments")).appointmentService.canExtend(s.astrologerId, s.appointmentId).catch(() => false)
    : false;
  return {
    id: s.id, sessionNumber: s.sessionNumber, status: s.status, endReason: s.endReason, endText: s.endReason ? endText(s.endReason, s.channel) : null, role,
    channel: s.channel ?? "chat",
    call: isCall(s.channel) ? await callView(s, role) : null,
    astrologer: { id: s.astrologerId, ...s.astrologer },
    // The astrologer sees the birth details the customer shared; the customer sees nothing extra.
    customer: { name: s.customer.name, intake: role === "astrologer" ? s.intake : null },
    question: s.question,
    rate: s.rate, freeMinutes: s.freeMinutes, minutesCharged: s.minutesCharged, freeUsed: s.freeUsed,
    amountPaise: role === "customer" ? s.chargedPaise - s.refundedPaise : s.status === "ended" ? s.earningPaise : Math.floor((s.chargedPaise * (100 - s.commissionPct)) / 100),
    billing: s.status !== "active" ? "stopped" : s.billFrom ? "running" : "waiting_reply",
    billFrom: s.billFrom,
    requestedAt: s.requestedAt, expiresAt: s.expiresAt, acceptedAt: s.acceptedAt, endedAt: s.endedAt,
    otherTyping: Boolean(s.typing[other] && now - Date.parse(s.typing[other]!) < TYPING_MS),
    otherReadSeq: s.read[other] ?? 0,
    otherOnline: Boolean(s.lastSeen[other] && now - Date.parse(s.lastSeen[other]!) < PRESENT_MS),
    lowBalance: role === "customer" ? s.lowBalance : false,
    balancePaise: bal,
    // A booked session that ends with its booked time: what is left of that time, not the wallet.
    minutesLeft: bal === null ? null : prepaid > 0 && !s.extend ? prepaidLeft : freeLeft + (ratePaise > 0 ? Math.floor(bal / ratePaise) : 0),
    rating: s.rating,
    canRate: role === "customer" && s.status === "ended" && !s.rating && s.minutesCharged > 0 && Date.now() - Date.parse(s.endedAt ?? s.requestedAt) < 7 * 86_400_000,
    tipPaise: s.tipPaise ?? 0,
    tipOptions: role === "customer" ? await tipOptionsFor(s) : null,
    booking: prepaid > 0 && s.appointmentId ? { appointmentId: s.appointmentId, minutes: prepaid, left: prepaidLeft, extend: Boolean(s.extend), canExtend } : null,
    version: s.version, msgSeq: s.msgSeq,
    serverNow: new Date(now).toISOString(),
  };
}

async function callView(s: ConsultSession, role: ConsultRole): Promise<NonNullable<SessionView["call"]>> {
  const st = await astroSettingsService.get();
  const m = s.media ?? EMPTY_MEDIA;
  const meIn = role === "customer" ? m.customerIn : m.astrologerIn;
  const otherIn = role === "customer" ? m.astrologerIn : m.customerIn;
  return {
    connected: Boolean(s.billFrom) && !m.gapStart, meIn, otherIn, gapStart: m.gapStart, pausedMs: s.pausedMs ?? 0,
    recording: s.recording?.status === "recording", reconnectSec: st.calls.reconnectSec,
    joinBy: !s.billFrom && s.acceptedAt ? new Date(Date.parse(s.acceptedAt) + st.calls.joinSec * 1000).toISOString() : null,
  };
}

/** Tips: on, chat ended with paid time, inside the window, and under the per-chat cap. */
async function tipOptionsFor(s: ConsultSession): Promise<{ presets: number[]; maxPaise: number } | null> {
  if (s.status !== "ended" || s.minutesCharged - s.freeUsed <= 0 || !s.endedAt) return null;
  const st = await astroSettingsService.get();
  if (!st.tips.enabled || Date.now() - Date.parse(s.endedAt) > st.tips.windowHours * 3600_000) return null;
  const left = st.tips.maxPerChat * 100 - (s.tipPaise ?? 0);
  if (left < 100) return null;
  return { presets: st.tips.presets.filter((p) => p * 100 <= left), maxPaise: left };
}

function roleOf(s: ConsultSession, who: { customerId?: string; astrologerId?: string }): ConsultRole | null {
  if (who.customerId && s.customerId === who.customerId) return "customer";
  if (who.astrologerId && s.astrologerId === who.astrologerId) return "astrologer";
  return null;
}

async function touch(s: ConsultSession, role: ConsultRole): Promise<ConsultSession> {
  const last = s.lastSeen[role] ? Date.parse(s.lastSeen[role]!) : 0;
  if (Date.now() - last < 5_000 || !OPEN.includes(s.status)) return s;
  const { ConsultSessionModel } = await M();
  // Presence is not a "change" for long-poll purposes: no version bump.
  const d = await ConsultSessionModel.findOneAndUpdate({ _id: s.id }, { $set: { [`lastSeen.${role}`]: nowIso() } }, { returnDocument: "after" }).lean<Doc>();
  return out(d) ?? s;
}

/* ============================================================ *
 * Public API
 * ============================================================ */

export const consultService = {
  /**
   * Open the session of a booked appointment (both sides are in the waiting
   * room). Starts active (nothing to accept); the booked minutes are already
   * paid. Same booking + attempt → the same session (safe for both sides and retries).
   */
  async startBooked(b: {
    appointmentId: string; attempt: number; channel: ConsultChannel; customerId: string; customerName: string;
    astrologerId: string; astrologer: { name: string; photo: string | null; slug: string }; intake: ConsultSession["intake"]; question: string;
    ratePaise: number; commissionPct: number; minutes: number;
  }): Promise<Result<{ id: string }>> {
    const { ConsultSessionModel } = await M();
    const requestId = `appt:${b.appointmentId}:${b.attempt}`;
    const again = out(await ConsultSessionModel.findOne({ requestId }).lean<Doc>());
    if (again) return ok({ id: again.id });
    const st = await astroSettingsService.get();
    if (isCall(b.channel)) {
      const { callsConfigured } = await import("@/core/livekit");
      if (!callsConfigured()) return fail(AppErrors.validation("Calls are not available right now. Please contact support.", { reason: "CALLS_OFF" }));
    }
    // One open session per side: finish the other one first.
    const openA = out(await ConsultSessionModel.findOne({ openAstro: b.astrologerId }).lean<Doc>());
    if (openA) { const f = await sweepOne(openA); if (OPEN.includes(f.status)) return fail(AppErrors.conflict("The astrologer is finishing another session. Please wait a moment.", { reason: "OTHER_BUSY" })); }
    const openC = out(await ConsultSessionModel.findOne({ openCustomer: b.customerId }).lean<Doc>());
    if (openC) { const f = await sweepOne(openC); if (OPEN.includes(f.status)) return fail(AppErrors.conflict("The customer has another consultation open. It must end first.", { reason: "OPEN_CHAT", sessionId: f.id })); }
    const now = new Date();
    const at = now.toISOString();
    const call = isCall(b.channel);
    try {
      const d = await ConsultSessionModel.create({
        sessionNumber: `CS-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`,
        requestId, channel: b.channel, status: "active",
        customerId: b.customerId, customer: { name: b.customerName }, astrologerId: b.astrologerId, astrologer: b.astrologer,
        intake: b.intake, question: b.question, rate: b.ratePaise / 100, commissionPct: b.commissionPct, freeMinutes: 0, freePayPct: 0,
        openAstro: b.astrologerId, openCustomer: b.customerId,
        requestedAt: at, expiresAt: at, acceptedAt: at, billFrom: call || st.billFromFirstReply ? null : at,
        pausedMs: 0, media: call ? EMPTY_MEDIA : null, recording: null,
        appointmentId: b.appointmentId, prepaidMinutes: b.minutes, extend: false, prepaidUnusedRefundPaise: 0,
        lastSeen: { customer: at, astrologer: at }, typing: {}, read: {}, msgSeq: 0, reports: [], version: 1,
      });
      const s = out(d.toObject() as Doc)!;
      await astrologerService.setBusy(b.astrologerId, s.id).catch(() => undefined);
      await systemMessage(s, `Booked ${LABEL[s.channel].toLowerCase()} started: ${b.minutes} minutes, already paid.${call ? " The time starts when you are both connected." : st.billFromFirstReply ? " The time starts with the astrologer's first reply." : ""}`);
      return ok({ id: s.id });
    } catch (e) {
      if (isDup(e, "requestId")) { const ex = out(await ConsultSessionModel.findOne({ requestId }).lean<Doc>()); if (ex) return ok({ id: ex.id }); }
      if (isDup(e, "openAstro")) return fail(AppErrors.conflict("The astrologer is finishing another session. Please wait a moment.", { reason: "OTHER_BUSY" }));
      if (isDup(e, "openCustomer")) return fail(AppErrors.conflict("The customer has another consultation open. It must end first.", { reason: "OPEN_CHAT" }));
      if (isDup(e, "sessionNumber")) return fail(AppErrors.conflict("Please try again."));
      throw e;
    }
  },

  /** For the appointment sweep: has this session ended, and how. */
  async sessionState(id: string): Promise<{ ended: boolean; minutesCharged: number; endReason: string | null; prepaidUnusedRefundPaise: number } | null> {
    const s0 = await get(id);
    if (!s0) return null;
    const s = OPEN.includes(s0.status) ? await sweepOne(s0) : s0;
    return { ended: !OPEN.includes(s.status), minutesCharged: s.minutesCharged, endReason: s.endReason, prepaidUnusedRefundPaise: s.prepaidUnusedRefundPaise ?? 0 };
  },

  /** Booked session: the customer goes on after the booked minutes at the per-minute rate. */
  async extend(customerId: string, id: string): Promise<Result<SessionView>> {
    const s = await get(id);
    if (!s || s.customerId !== customerId) return fail(AppErrors.notFound("Chat not found"));
    if (s.status !== "active" || !(s.prepaidMinutes ?? 0)) return fail(AppErrors.validation("This session cannot be continued."));
    if (s.extend) return ok(await view(s, "customer"));
    const { appointmentService } = await import("@/modules/appointments");
    if (!s.appointmentId || !(await appointmentService.canExtend(s.astrologerId, s.appointmentId))) return fail(AppErrors.validation(`${s.astrologer.name} has another booking soon, so this session cannot go on. You can book another time.`, { reason: "NO_EXTEND" }));
    const ratePaise = Math.round(s.rate * 100);
    if ((await balancePaise(customerId)) < ratePaise * 2) return fail(AppErrors.validation(`Add money to your wallet to continue (₹${(ratePaise * 2) / 100} for 2 minutes).`, { reason: "LOW_BALANCE", needPaise: ratePaise * 2 }));
    const done = await cas(id, ["active"], { extend: true });
    if (!done) return fail(AppErrors.validation("This session already ended."));
    await systemMessage(done, `The customer chose to continue after the booked time at ₹${s.rate}/min from the wallet.`);
    return ok(await view(done, "customer"));
  },

  /** Customer asks an online astrologer for a chat, a voice call or a video call. Idempotent on requestId. */
  async request(customerId: string, input: { astrologerId: string; requestId: string; question?: string; channel?: ConsultChannel }): Promise<Result<SessionView>> {
    const channel: ConsultChannel = input.channel ?? "chat";
    const kind = channel === "chat" ? "chat" : channel === "video" ? "video call" : "call";
    const { ConsultSessionModel, ConsultBlockModel } = await M();
    const again = out(await ConsultSessionModel.findOne({ requestId: input.requestId }).lean<Doc>());
    if (again) return again.customerId === customerId ? ok(await view(again, "customer")) : fail(AppErrors.conflict("This request was already used."));

    const open = out(await ConsultSessionModel.findOne({ openCustomer: customerId }).lean<Doc>());
    if (open) {
      const fresh = await sweepOne(open);
      if (OPEN.includes(fresh.status)) {
        if (fresh.astrologerId === input.astrologerId) return ok(await view(fresh, "customer"));
        return fail(AppErrors.conflict(`You already have a ${LABEL[fresh.channel ?? "chat"].toLowerCase()} in progress. Finish it before starting another.`, { reason: "OPEN_CHAT", sessionId: fresh.id, channel: fresh.channel ?? "chat" }));
      }
    }

    const st = await astroSettingsService.get();
    const a = await astrologerService.getInternal(input.astrologerId);
    if (!a || a.status !== "approved" || a.hidden) return fail(AppErrors.notFound("This astrologer is not available"));
    if (isCall(channel)) {
      const { callsConfigured } = await import("@/core/livekit");
      const on = channel === "video" ? st.calls.video : st.calls.voice;
      if (!on || !callsConfigured()) return fail(AppErrors.validation(`${kind[0].toUpperCase()}${kind.slice(1)}s are not available right now. You can chat instead.`, { reason: "CALLS_OFF" }));
    }
    if (!isOnline(a, st) || !a.presence.channels[channel] || a.rates[channel] <= 0) return fail(AppErrors.validation(`${a.displayName} is not taking ${kind}s right now. Please try another astrologer${channel === "chat" ? "" : " or chat instead"}.`, { reason: "OFFLINE" }));
    {
      // Live for everyone right now: one-to-one chats wait; send the customer to the live instead.
      const { liveOf } = await import("@/modules/live");
      const liveId = await liveOf(a.id).catch(() => null);
      if (liveId) return fail(AppErrors.validation(`${a.displayName} is live right now. Join the live to ask your question.`, { reason: "LIVE", liveId }));
    }
    {
      // People are waiting in line: be fair, join the line (the offered customer passes).
      const { queueGate } = await import("./consult.waitlist");
      const g = await queueGate(a.id, customerId, input.requestId).catch(() => ({ allowed: true as const }));
      if (!g.allowed) return fail(AppErrors.conflict(`${a.displayName} has ${g.waiting} ${g.waiting === 1 ? "person" : "people"} waiting. Join the waitlist to get your turn.`, { reason: "QUEUE", waiting: g.waiting }));
    }
    if (await ConsultBlockModel.exists({ astrologerId: a.id, customerId })) return fail(AppErrors.validation(`${a.displayName} is not taking chats right now. Please try another astrologer.`, { reason: "OFFLINE" }));
    {
      // A booked appointment starts soon: keep the astrologer free for it.
      const { appointmentService } = await import("@/modules/appointments");
      const soon = await appointmentService.busyFor(a.id).catch(() => null);
      if (soon) return fail(AppErrors.validation(`${a.displayName} has a booked session at ${new Date(soon.startAt).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" })}. Please book a time or try another astrologer.`, { reason: "BOOKED", startAt: soon.startAt }));
    }

    const { customerService } = await import("@/modules/customers");
    const c = await customerService.getById(customerId);
    if (!c.ok) return fail(AppErrors.unauthorized("Please sign in again"));
    const rate = a.rates[channel];
    // First-chat offer: new customer (one per phone, ever) with an astrologer who takes offer chats.
    const { firstChatOffer } = await import("./consult.offer");
    const freeMinutes = st.firstSessionFreeMinutes > 0 && (channel === "chat" || st.calls.freeOffer) && (await firstChatOffer.takes(a.id, rate)) && (await firstChatOffer.eligible(customerId)) ? st.firstSessionFreeMinutes : 0;
    const need = Math.max(0, st.minStartMinutes - freeMinutes) * Math.round(rate * 100);
    const bal = await balancePaise(customerId);
    if (bal < need) return fail(AppErrors.validation(`You need at least ₹${need / 100} (${st.minStartMinutes} minutes) in your wallet to start this ${kind}.`, { reason: "LOW_BALANCE", needPaise: need, balancePaise: bal }));

    let intake: ConsultSession["intake"] = null;
    try {
      const { astroProfileService } = await import("@/modules/astro-profiles");
      const p = await astroProfileService.getPrimary(customerId);
      if (p.ok && p.value) intake = { name: p.value.fullName, dob: p.value.dob, birthTime: p.value.birthTime ?? "", birthPlace: p.value.birthPlace ?? "", gender: p.value.gender ?? "" };
    } catch { /* intake is optional */ }

    const now = new Date();
    const question = maskContacts((input.question ?? "").trim().slice(0, 500)).text;
    try {
      const d = await ConsultSessionModel.create({
        sessionNumber: `CS-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`,
        requestId: input.requestId, channel, status: "requested",
        customerId, customer: { name: (c.value.name || "Customer").split(" ")[0].slice(0, 40) },
        astrologerId: a.id, astrologer: { name: a.displayName, photo: a.photo ?? null, slug: a.slug },
        intake, question, rate, commissionPct: a.commissionPct ?? st.commissionPct, freeMinutes, freePayPct: freeMinutes ? st.firstChat.astrologerPayPct : 0,
        openAstro: a.id, openCustomer: customerId,
        requestedAt: now.toISOString(), expiresAt: new Date(now.getTime() + (isCall(channel) ? st.calls.ringSec : st.requestTimeoutSec) * 1000).toISOString(),
        pausedMs: 0, media: isCall(channel) ? EMPTY_MEDIA : null, recording: null,
        lastSeen: { customer: now.toISOString() }, typing: {}, read: {}, msgSeq: 0, reports: [], version: 1,
      });
      const s = out(d.toObject() as Doc)!;
      await astrologerService.setBusy(a.id, s.id).catch(() => undefined);
      return ok(await view(s, "customer"));
    } catch (e) {
      if (isDup(e, "requestId")) {
        const ex = out(await ConsultSessionModel.findOne({ requestId: input.requestId }).lean<Doc>());
        return ex && ex.customerId === customerId ? ok(await view(ex, "customer")) : fail(AppErrors.conflict("Please try again."));
      }
      if (isDup(e, "openAstro")) return fail(AppErrors.conflict(`${a.displayName} is in another consultation. Please try again in a few minutes or pick another astrologer.`, { reason: "BUSY" }));
      if (isDup(e, "openCustomer")) return fail(AppErrors.conflict(`You already have a consultation in progress.`, { reason: "OPEN_CHAT" }));
      if (isDup(e, "sessionNumber")) return fail(AppErrors.conflict("Please try again."));
      throw e;
    }
  },

  /** The customer's open session (to resume after the app was closed). */
  async active(customerId: string): Promise<Result<SessionView | null>> {
    const { ConsultSessionModel } = await M();
    const s = out(await ConsultSessionModel.findOne({ openCustomer: customerId }).lean<Doc>());
    if (!s) return ok(null);
    const fresh = await sweepOne(s);
    return ok(OPEN.includes(fresh.status) ? await view(fresh, "customer") : null);
  },

  /** Astrologer inbox: waiting requests + the live session. */
  async inbox(astrologerId: string): Promise<{ requests: SessionView[]; active: SessionView | null }> {
    const { ConsultSessionModel } = await M();
    const rows = (await ConsultSessionModel.find({ astrologerId, status: { $in: OPEN } }).sort({ requestedAt: 1 }).lean<Doc[]>()).map(out).filter(Boolean) as ConsultSession[];
    const fresh: ConsultSession[] = [];
    for (const r of rows) fresh.push(await sweepOne(r));
    const req = fresh.filter((s) => s.status === "requested");
    const act = fresh.find((s) => s.status === "active") ?? null;
    return { requests: await Promise.all(req.map((s) => view(s, "astrologer"))), active: act ? await view(await touch(act, "astrologer"), "astrologer") : null };
  },

  async accept(astrologerId: string, id: string): Promise<Result<SessionView>> {
    const s = await get(id);
    if (!s || s.astrologerId !== astrologerId) return fail(AppErrors.notFound("Request not found"));
    if (s.status === "active") return ok(await view(s, "astrologer"));
    if (s.status !== "requested") return fail(AppErrors.validation("This request is no longer waiting (it was cancelled or timed out)."));
    if (Date.parse(s.expiresAt) <= Date.now()) { await endSession(s, "missed", "System"); return fail(AppErrors.validation("This request timed out.")); }
    const st = await astroSettingsService.get();
    const need = Math.max(0, st.minStartMinutes - s.freeMinutes) * Math.round(s.rate * 100);
    if ((await balancePaise(s.customerId)) < need) { await endSession(s, "insufficient", "System"); return fail(AppErrors.validation("The customer no longer has enough wallet balance. The request was closed.")); }
    const at = nowIso();
    // Calls: the meter waits until both are connected in the room.
    const call = isCall(s.channel);
    const done = await cas(id, ["requested"], { status: "active", acceptedAt: at, billFrom: call || st.billFromFirstReply ? null : at, "lastSeen.astrologer": at });
    if (!done) { const cur = await get(id); return cur?.status === "active" ? ok(await view(cur, "astrologer")) : fail(AppErrors.validation("This request is no longer waiting.")); }
    await systemMessage(done, call
      ? `${done.astrologer.name} answered. Connecting the call… Billing starts when you are both connected.`
      : `${done.astrologer.name} joined the chat.${st.billFromFirstReply ? " Billing starts with their first reply." : ""}`);
    try { const { pushEvents } = await import("@/modules/push"); await (call ? pushEvents.callAccepted(done) : pushEvents.chatAccepted(done)); } catch { /* push is best effort */ }
    return ok(await view((await get(id)) ?? done, "astrologer"));
  },

  async decline(astrologerId: string, id: string): Promise<Result<SessionView>> {
    const s = await get(id);
    if (!s || s.astrologerId !== astrologerId) return fail(AppErrors.notFound("Request not found"));
    if (s.status !== "requested") return ok(await view(s, "astrologer"));
    const done = await endSession(s, "declined", "Astrologer");
    return ok(await view(done ?? s, "astrologer"));
  },

  /** Customer withdraws a request that was not accepted yet. */
  async cancel(customerId: string, id: string): Promise<Result<SessionView>> {
    const s = await get(id);
    if (!s || s.customerId !== customerId) return fail(AppErrors.notFound("Chat not found"));
    if (s.status === "active") return fail(AppErrors.validation("The astrologer already joined. Use End chat."));
    if (s.status !== "requested") return ok(await view(s, "customer"));
    return ok(await view((await endSession(s, "cancelled", "Customer")) ?? s, "customer"));
  },

  async end(who: { customerId?: string; astrologerId?: string }, id: string): Promise<Result<SessionView>> {
    const s = await get(id);
    const role = s ? roleOf(s, who) : null;
    if (!s || !role) return fail(AppErrors.notFound("Chat not found"));
    if (s.status === "requested" && role === "customer") return this.cancel(who.customerId!, id);
    if (s.status !== "active") return ok(await view(s, role));
    return ok(await view((await endSession(s, role === "customer" ? "customer" : "astrologer", role === "customer" ? "Customer" : "Astrologer")) ?? s, role));
  },

  /**
   * Send a message. `card` is only ever built on the server (remedy
   * suggestions); the HTTP route never passes one from the client.
   */
  async send(who: { customerId?: string; astrologerId?: string }, id: string, text: string, clientId: string, card?: ConsultCard): Promise<Result<ConsultMessage>> {
    const s0 = await get(id);
    const role = s0 ? roleOf(s0, who) : null;
    if (!s0 || !role) return fail(AppErrors.notFound("Chat not found"));
    const st = await astroSettingsService.get();
    let s = await sweepOne(s0);
    if (s.status !== "active") return fail(AppErrors.validation(s.status === "requested" ? "Wait for the astrologer to join." : "This chat has ended.", { reason: "NOT_ACTIVE" }));
    const clean = text.replace(/\s+$/g, "").slice(0, 2000);
    if (!clean.trim()) return fail(AppErrors.validation("Type a message"));
    const { ConsultSessionModel, ConsultMessageModel } = await M();
    const dup = await ConsultMessageModel.findOne({ sessionId: id, clientId }).lean<Doc>();
    if (dup) return ok(msgOut(dup));
    const m = st.maskContactInfo && !card ? maskContacts(clean) : { text: clean, masked: false };
    const at = nowIso();
    // First astrologer reply starts the meter.
    // Chat only: the first astrologer reply starts the meter (a call starts on connect).
    const firstReply = role === "astrologer" && !s.firstReplyAt && !isCall(s.channel);
    const bumped = out(await ConsultSessionModel.findOneAndUpdate(
      { _id: id, status: "active" },
      { $inc: { msgSeq: 1, version: 1 }, $set: { [`lastSeen.${role}`]: at, [`typing.${role}`]: null, [`read.${role}`]: s.msgSeq + 1, ...(firstReply ? { firstReplyAt: at, ...(s.billFrom ? {} : { billFrom: at }) } : {}) } },
      { returnDocument: "after" },
    ).lean<Doc>());
    if (!bumped) return fail(AppErrors.validation("This chat has ended.", { reason: "NOT_ACTIVE" }));
    try {
      const d = await ConsultMessageModel.create({ sessionId: id, seq: bumped.msgSeq, from: role, text: m.text, masked: m.masked, clientId, at, ...(card ? { card } : {}) });
      s = bumped;
      if (firstReply) await bill(s);
      // The customer is not looking at the chat (app closed / in the background): tell their phone.
      const seen = bumped.lastSeen.customer ? Date.parse(bumped.lastSeen.customer) : 0;
      if (role === "astrologer" && Date.now() - seen > CUSTOMER_AWAY_MS) {
        try { const { pushEvents } = await import("@/modules/push"); await pushEvents.chatMessage(bumped, card ? `Suggested: ${card.name}` : m.text); } catch { /* best effort */ }
      }
      return ok(msgOut(d.toObject() as Doc));
    } catch (e) {
      if (isDup(e, "clientId")) { const x = await ConsultMessageModel.findOne({ sessionId: id, clientId }).lean<Doc>(); if (x) return ok(msgOut(x)); }
      throw e;
    }
  },

  async typing(who: { customerId?: string; astrologerId?: string }, id: string): Promise<void> {
    const s = await get(id);
    const role = s ? roleOf(s, who) : null;
    if (!s || !role || s.status !== "active") return;
    await bumpVersion(id, { [`typing.${role}`]: nowIso(), [`lastSeen.${role}`]: nowIso() });
  },

  async read(who: { customerId?: string; astrologerId?: string }, id: string, seq: number): Promise<void> {
    const s = await get(id);
    const role = s ? roleOf(s, who) : null;
    if (!s || !role || (s.read[role] ?? 0) >= seq) return;
    await bumpVersion(id, { [`read.${role}`]: Math.min(seq, s.msgSeq) });
  },

  /**
   * Long-poll: returns at once when the session changed (version ≠ v) or new
   * messages after `after` exist; otherwise waits up to `waitMs`. Also keeps
   * the caller's presence fresh and runs the timers / billing.
   */
  async events(who: { customerId?: string; astrologerId?: string }, id: string, after: number, v: number, waitMs: number): Promise<Result<{ session: SessionView; messages: ConsultMessage[] }>> {
    let s = await get(id);
    const role = s ? roleOf(s, who) : null;
    if (!s || !role) return fail(AppErrors.notFound("Chat not found"));
    const { ConsultMessageModel } = await M();
    // Busy endpoint: also lets due pushes go out without waiting for the cron (throttled to 30 s).
    void import("@/modules/push").then((p) => p.pushService.maybeSweep()).catch(() => undefined);
    const until = Date.now() + Math.min(Math.max(waitMs, 0), 20_000);
    for (;;) {
      s = await touch(s!, role);
      s = await sweepOne(s);
      const changed = s.version !== v || s.msgSeq > after;
      if (changed || Date.now() >= until) {
        const msgs = s.msgSeq > after ? (await ConsultMessageModel.find({ sessionId: id, seq: { $gt: after } }).sort({ seq: 1 }).limit(200).lean<Doc[]>()).map(msgOut) : [];
        return ok({ session: await view(s, role), messages: msgs });
      }
      await new Promise((r) => setTimeout(r, 900));
      s = (await get(id)) ?? s;
    }
  },

  async rate(customerId: string, id: string, stars: number, text: string): Promise<Result<SessionView>> {
    const s = await get(id);
    if (!s || s.customerId !== customerId) return fail(AppErrors.notFound("Chat not found"));
    if (s.rating) return ok(await view(s, "customer"));
    const v = await view(s, "customer");
    if (!v.canRate) return fail(AppErrors.validation("This chat cannot be rated."));
    const st = await astroSettingsService.get();
    const rating = { stars, text: maskContacts(text.trim().slice(0, 500)).text, at: nowIso(), status: st.moderateReviews ? "pending" : "approved" };
    const done = await bumpVersion(id, { rating });
    if (rating.status === "approved") await recomputeRating(s.astrologerId);
    return ok(await view(done ?? s, "customer"));
  },

  /**
   * Tip after a chat, paid from the wallet, 100% to the astrologer.
   * Idempotent on requestId (wallet key + session push are both guarded).
   */
  async tip(customerId: string, id: string, amountPaise: number, requestId: string): Promise<Result<SessionView>> {
    const s = await get(id);
    if (!s || s.customerId !== customerId) return fail(AppErrors.notFound("Chat not found"));
    if ((s.tips ?? []).some((t) => t.requestId === requestId)) return ok(await view(s, "customer"));
    const opt = await tipOptionsFor(s);
    if (!opt) return fail(AppErrors.validation("A tip cannot be added to this chat.", { reason: "TIP_CLOSED" }));
    if (!Number.isSafeInteger(amountPaise) || amountPaise < 100 || amountPaise % 100 !== 0) return fail(AppErrors.validation("Enter a whole rupee amount, ₹1 or more."));
    if (amountPaise > opt.maxPaise) return fail(AppErrors.validation(`The most you can tip on this chat is ₹${opt.maxPaise / 100}.`));
    const w = await wallet();
    const r = await w.charge(customerId, `tip:${id}:${requestId}`, amountPaise, id, `Tip for ${s.astrologer.name} · chat ${s.sessionNumber}`);
    if (r.status === "insufficient") return fail(AppErrors.validation(`Not enough wallet balance for a ₹${amountPaise / 100} tip.`, { reason: "LOW_BALANCE", needPaise: amountPaise, balancePaise: r.balance.cashPaise + r.balance.promoPaise }));
    const at = nowIso();
    const { ConsultSessionModel } = await M();
    const done = out(await ConsultSessionModel.findOneAndUpdate(
      { _id: id, "tips.requestId": { $ne: requestId } },
      { $inc: { tipPaise: amountPaise, version: 1 }, $push: { tips: { requestId, amountPaise, at } } },
      { returnDocument: "after" },
    ).lean<Doc>());
    const cur = done ?? (await get(id)) ?? s;
    if (done) {
      await systemMessage(done, `${done.customer.name} sent a tip of ₹${amountPaise / 100}. Thank you.`);
      try {
        const { earningsLedger } = await import("@/modules/earnings");
        await earningsLedger.tip({ sessionId: id, sessionNumber: s.sessionNumber, requestId, astrologerId: s.astrologerId, amountPaise, from: s.customer.name, at });
      } catch { /* reconciled below */ }
    }
    return ok(await view(cur, "customer"));
  },

  async report(who: { customerId?: string; astrologerId?: string }, id: string, reason: string): Promise<Result<{ ok: true }>> {
    const s = await get(id);
    const role = s ? roleOf(s, who) : null;
    if (!s || !role) return fail(AppErrors.notFound("Chat not found"));
    const { ConsultSessionModel } = await M();
    await ConsultSessionModel.updateOne({ _id: id }, { $push: { reports: { by: role, reason: reason.trim().slice(0, 500), at: nowIso() } } });
    await auditService.record({ action: "update", entity: "consultation", entityId: id, entityLabel: s.sessionNumber, summary: `Chat ${s.sessionNumber} reported by the ${role}: ${reason.trim().slice(0, 120)}`, actor: role === "customer" ? "Customer" : "Astrologer" }).catch(() => undefined);
    return ok({ ok: true });
  },

  /** Call: a join token for this person (only while the call is on). */
  async callJoin(who: { customerId?: string; astrologerId?: string }, id: string): Promise<Result<{ url: string; token: string; video: boolean; identity: string; other: string }>> {
    const s0 = await get(id);
    const role = s0 ? roleOf(s0, who) : null;
    if (!s0 || !role) return fail(AppErrors.notFound("Call not found"));
    const s = await sweepOne(s0);
    return joinToken(s, role, role === "customer" ? s.customer.name : s.astrologer.name);
  },

  /** A LiveKit room event for a call (webhook): re-check the room now. */
  async pokeCall(id: string): Promise<void> {
    const s = await get(id);
    if (!s || !isCall(s.channel) || s.status !== "active") return;
    await sweepCall(s, await astroSettingsService.get(), true);
  },

  /** Astrologer blocks the customer from future chats (and ends the current one). */
  async block(astrologerId: string, id: string, reason: string): Promise<Result<{ ok: true }>> {
    const s = await get(id);
    if (!s || s.astrologerId !== astrologerId) return fail(AppErrors.notFound("Chat not found"));
    const { ConsultBlockModel } = await M();
    await ConsultBlockModel.updateOne({ astrologerId, customerId: s.customerId }, { $set: { reason: reason.slice(0, 300), at: nowIso(), via: "chat", name: s.customer?.name ?? "" } }, { upsert: true });
    if (OPEN.includes(s.status)) await endSession(s, s.status === "requested" ? "declined" : "astrologer", "Astrologer");
    return ok({ ok: true });
  },

  async history(who: { customerId?: string; astrologerId?: string }, limit = 50): Promise<SessionView[]> {
    const { ConsultSessionModel } = await M();
    const q = who.customerId ? { customerId: who.customerId } : { astrologerId: who.astrologerId };
    const rows = (await ConsultSessionModel.find(q).sort({ requestedAt: -1 }).limit(Math.min(limit, 100)).lean<Doc[]>()).map(out).filter(Boolean) as ConsultSession[];
    return Promise.all(rows.map((s) => view(s, who.customerId ? "customer" : "astrologer")));
  },

  async transcript(who: { customerId?: string; astrologerId?: string }, id: string): Promise<Result<{ session: SessionView; messages: ConsultMessage[] }>> {
    return this.events(who, id, 0, -1, 0);
  },

  /* ---------- reviews (from rated consultations) ---------- */

  /** Public: approved reviews of an astrologer (with text), newest first, + star summary of all approved ratings. */
  async publicReviews(astrologerId: string, f: { before?: string; stars?: number; limit?: number } = {}): Promise<{ summary: { avg: number; count: number; dist: [number, number, number, number, number] }; reviews: AstroReviewView[]; nextBefore: string | null }> {
    const { ConsultSessionModel } = await M();
    const limit = Math.min(Math.max(f.limit ?? 10, 1), 30);
    const q: Record<string, unknown> = { astrologerId, "rating.status": "approved", "rating.text": { $nin: ["", null] } };
    if (f.stars && f.stars >= 1 && f.stars <= 5) q["rating.stars"] = f.stars;
    if (f.before && !Number.isNaN(Date.parse(f.before))) q["rating.at"] = { $lt: f.before };
    const [docs, agg] = await Promise.all([
      ConsultSessionModel.find(q).select("rating customer channel minutesCharged").sort({ "rating.at": -1 }).limit(limit + 1).lean<Doc[]>(),
      ConsultSessionModel.aggregate<{ _id: number; n: number }>([{ $match: { astrologerId, "rating.status": "approved" } }, { $group: { _id: "$rating.stars", n: { $sum: 1 } } }]),
    ]);
    const dist: [number, number, number, number, number] = [0, 0, 0, 0, 0];
    for (const a of agg) if (a._id >= 1 && a._id <= 5) dist[a._id - 1] = a.n;
    const count = dist.reduce((s, n) => s + n, 0);
    const avg = count ? Math.round((dist.reduce((s, n, i) => s + n * (i + 1), 0) / count) * 10) / 10 : 0;
    const rows = docs.slice(0, limit).map((d) => reviewView(d, false));
    return { summary: { avg, count, dist }, reviews: rows, nextBefore: docs.length > limit ? rows[rows.length - 1].at : null };
  },

  /** Partner panel: my reviews (approved and waiting for a check), newest first. */
  async myReviews(astrologerId: string, f: { before?: string; filter?: "all" | "unanswered" | "low" } = {}): Promise<{ reviews: AstroReviewView[]; nextBefore: string | null; summary: { avg: number; count: number; unanswered: number } }> {
    const { ConsultSessionModel } = await M();
    const q: Record<string, unknown> = { astrologerId, "rating.status": { $in: ["approved", "pending"] } };
    if (f.filter === "unanswered") { q["rating.reply"] = null; q["rating.text"] = { $nin: ["", null] }; }
    if (f.filter === "low") q["rating.stars"] = { $lte: 3 };
    if (f.before && !Number.isNaN(Date.parse(f.before))) q["rating.at"] = { $lt: f.before };
    const [docs, agg, unanswered] = await Promise.all([
      ConsultSessionModel.find(q).select("rating customer channel minutesCharged sessionNumber").sort({ "rating.at": -1 }).limit(31).lean<Doc[]>(),
      ConsultSessionModel.aggregate<{ avg: number; n: number }>([{ $match: { astrologerId, "rating.status": "approved" } }, { $group: { _id: null, avg: { $avg: "$rating.stars" }, n: { $sum: 1 } } }]),
      ConsultSessionModel.countDocuments({ astrologerId, "rating.status": "approved", "rating.reply": null, "rating.text": { $nin: ["", null] } }),
    ]);
    const rows = docs.slice(0, 30).map((d) => reviewView(d, true));
    return { reviews: rows, nextBefore: docs.length > 30 ? rows[rows.length - 1].at : null, summary: { avg: Math.round((agg[0]?.avg ?? 0) * 10) / 10, count: agg[0]?.n ?? 0, unanswered } };
  },

  /** The astrologer answers a review (once, editable; empty text removes it). Checked for bad words; contacts hidden. */
  async replyReview(astrologerId: string, id: string, text: string): Promise<Result<AstroReviewView>> {
    const s = await get(id);
    if (!s || s.astrologerId !== astrologerId || !s.rating) return fail(AppErrors.notFound("Review not found"));
    const { checkReviewText } = await import("@/modules/reviews");
    const c = checkReviewText(text.slice(0, 600));
    if (!c.ok) return fail(AppErrors.validation(c.message));
    const { ConsultSessionModel } = await M();
    const d = await ConsultSessionModel.findOneAndUpdate({ _id: id, astrologerId }, { $set: { "rating.reply": c.text ? { text: c.text, at: nowIso() } : null } }, { returnDocument: "after" }).lean<Doc>();
    return d ? ok(reviewView(d, true)) : fail(AppErrors.notFound("Review not found"));
  },

  /** The astrologer asks support to check a review (abuse, wrong person…). It stays visible until an admin decides. */
  async reportReview(astrologerId: string, id: string, reason: string): Promise<Result<AstroReviewView>> {
    const s = await get(id);
    if (!s || s.astrologerId !== astrologerId || !s.rating) return fail(AppErrors.notFound("Review not found"));
    const { ConsultSessionModel } = await M();
    const d = await ConsultSessionModel.findOneAndUpdate({ _id: id, astrologerId }, { $set: { "rating.report": { reason: reason.trim().slice(0, 300), at: nowIso() } } }, { returnDocument: "after" }).lean<Doc>();
    await auditService.record({ action: "update", entity: "consultation", entityId: id, entityLabel: s.sessionNumber, summary: `Astrologer asked to check a review: ${reason.trim().slice(0, 100)}`, actor: "Astrologer" }).catch(() => undefined);
    return d ? ok(reviewView(d, true)) : fail(AppErrors.notFound("Review not found"));
  },

  /* ---------- admin ---------- */

  async adminList(f: { status?: string; limit?: number }): Promise<ConsultSession[]> {
    const { ConsultSessionModel } = await M();
    const q = f.status === "live" ? { status: { $in: OPEN } } : f.status === "reported" ? { "reports.0": { $exists: true } } : f.status === "reviews" ? { $or: [{ "rating.status": "pending" }, { "rating.report": { $ne: null }, "rating.status": "approved" }] } : {};
    return ((await ConsultSessionModel.find(q).sort({ requestedAt: -1 }).limit(Math.min(f.limit ?? 100, 200)).lean<Doc[]>()).map(out).filter(Boolean)) as ConsultSession[];
  },

  async adminGet(id: string): Promise<Result<{ session: ConsultSession; messages: ConsultMessage[] }>> {
    const s = await get(id);
    if (!s) return fail(AppErrors.notFound("Chat not found"));
    const { ConsultMessageModel } = await M();
    const messages = (await ConsultMessageModel.find({ sessionId: id }).sort({ seq: 1 }).limit(2000).lean<Doc[]>()).map(msgOut);
    return ok({ session: s, messages });
  },

  async adminEnd(id: string, adminName: string): Promise<Result<ConsultSession>> {
    const s = await get(id);
    if (!s) return fail(AppErrors.notFound("Chat not found"));
    if (!OPEN.includes(s.status)) return ok(s);
    return ok((await endSession(s, s.status === "requested" ? "cancelled" : "admin", adminName)) ?? s);
  },

  /** Refund part or all of what was charged, to the customer's wallet. Never more than charged. */
  async adminRefund(id: string, amountPaise: number, reason: string, adminName: string, requestId: string): Promise<Result<ConsultSession>> {
    const s = await get(id);
    if (!s) return fail(AppErrors.notFound("Chat not found"));
    if (OPEN.includes(s.status)) return fail(AppErrors.validation("End the chat before refunding."));
    const left = s.chargedPaise - s.refundedPaise;
    if (!Number.isSafeInteger(amountPaise) || amountPaise <= 0 || amountPaise > left) return fail(AppErrors.validation(`Refund between ₹0.01 and ₹${left / 100}`));
    const { ConsultSessionModel } = await M();
    // Reserve the amount first (atomic), so two clicks cannot refund twice.
    const held = await ConsultSessionModel.findOneAndUpdate({ _id: id, refundedPaise: s.refundedPaise }, { $inc: { refundedPaise: amountPaise, version: 1 } }, { returnDocument: "after" }).lean<Doc>();
    if (!held) return fail(AppErrors.conflict("This chat was just updated. Reload and try again."));
    try {
      const w = await wallet();
      await w.refund(s.customerId, `consultrefund:${id}:${requestId}`, { cashPaise: amountPaise, promoPaise: 0 }, id, `Refund for chat ${s.sessionNumber}: ${reason}`, adminName);
    } catch (e) {
      await ConsultSessionModel.updateOne({ _id: id }, { $inc: { refundedPaise: -amountPaise, version: 1 } });
      return fail(AppErrors.internal(e instanceof Error ? e.message : "Refund failed"));
    }
    await auditService.record({ action: "refund", entity: "consultation", entityId: id, entityLabel: s.sessionNumber, summary: `Refunded ₹${amountPaise / 100} for chat ${s.sessionNumber}: ${reason}`, actor: adminName }).catch(() => undefined);
    // The astrologer's share of the refunded money comes back out of their earnings.
    try {
      const { earningsLedger } = await import("@/modules/earnings");
      await earningsLedger.refund({ sessionId: id, sessionNumber: s.sessionNumber, requestId, astrologerId: s.astrologerId, refundPaise: amountPaise, commissionPct: s.commissionPct, actor: adminName });
    } catch { /* reconciled later */ }
    return ok(out(held)!);
  },

  async moderateReview(id: string, approve: boolean): Promise<Result<ConsultSession>> {
    const s = await get(id);
    if (!s?.rating) return fail(AppErrors.notFound("Review not found"));
    const done = await bumpVersion(id, { "rating.status": approve ? "approved" : "rejected" });
    await recomputeRating(s.astrologerId);
    return ok(done ?? s);
  },

  newClientId: () => newId("cm"),
};

/* ---------- review view ---------- */
export interface AstroReviewView {
  id: string;
  stars: number;
  text: string;
  /** "Rahul S." */
  author: string;
  channel: ConsultChannel;
  minutes: number;
  at: string;
  reply: { text: string; at: string } | null;
  /** Partner panel only. */
  status?: "pending" | "approved" | "rejected";
  reported?: boolean;
  sessionNumber?: string;
}
function reviewView(d: Doc, forAstrologer: boolean): AstroReviewView {
  const r = (d.rating ?? {}) as NonNullable<ConsultSession["rating"]>;
  const name = String((d.customer as { name?: string } | undefined)?.name ?? "");
  const first = name.trim().split(/\s+/)[0] ?? "";
  return {
    id: String(d._id), stars: r.stars, text: r.text ?? "", author: first ? `${first[0].toUpperCase()}${first.slice(1, 20)}` : "Customer",
    channel: (d.channel as ConsultChannel) ?? "chat", minutes: Number(d.minutesCharged ?? 0), at: r.at, reply: r.reply ?? null,
    ...(forAstrologer ? { status: r.status, reported: Boolean(r.report), sessionNumber: d.sessionNumber as string } : {}),
  };
}
async function recomputeRating(astrologerId: string) {
  const { ConsultSessionModel } = await M();
  const r = await ConsultSessionModel.aggregate([{ $match: { astrologerId, "rating.status": "approved" } }, { $group: { _id: null, avg: { $avg: "$rating.stars" }, n: { $sum: 1 } } }]);
  await astrologerService.setRating(astrologerId, r[0]?.avg ?? 0, r[0]?.n ?? 0).catch(() => undefined);
}
