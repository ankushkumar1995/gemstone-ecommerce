import "server-only";
/**
 * Booked appointments: a fixed time with an astrologer, paid in advance from
 * the wallet.
 *
 *   book        the slot must still be free (15-minute locks, see the model),
 *               the money is taken from the wallet, both sides are told and
 *               reminders are queued (24 h, 1 h, 5 min before)
 *   join        each side taps "Join" from a few minutes before the start;
 *               when both are there a normal consult session opens with the
 *               booked minutes already paid (`prepaidMinutes`)
 *   after       booked minutes used up → ends, or continues per minute if the
 *               customer chose to and the astrologer is free
 *   cancel      customer: free up to `freeCancelHours` before, then a part
 *               comes back; astrologer or admin: always a full refund
 *   no-show     nobody / only the customer came → full refund; only the
 *               astrologer came → `customerNoShowRefundPct` back, the
 *               astrologer is paid on the rest
 * Every money step is idempotent (wallet keys, ledger keys) and re-run by the
 * sweep until `settledAt` is set, so a crash in the middle heals itself.
 */
import mongoose from "mongoose";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { astroSettingsService, type AppointmentSettings } from "@/modules/astro-settings";
import { astrologerService } from "@/modules/astrologers";
import type { Astrologer } from "@/modules/astrologers";
import type { ConsultChannel } from "@/modules/consultations/consult.types";
import { BLOCK_MS, DAY_MS, addDays, blockOf, blocksFor, istAt, istDate, istHm, istLabel, istWeekday } from "./appointment.time";
import type { AppointmentDoc, AppointmentStatus, CancelBy, PrefsDoc } from "./appointment.model";

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./appointment.model");
}
const nowIso = () => new Date().toISOString();
const isOid = (s: string) => /^[a-f0-9]{24}$/i.test(s);
const OPEN: AppointmentStatus[] = ["confirmed", "live"];
const FINAL: AppointmentStatus[] = ["completed", "cancelled", "no_show_customer", "no_show_astrologer"];
/** A side counts as "in the waiting room" this long after its last Join poll. */
const PRESENT_MS = 40_000;
/** Changed your mind right after booking: free for this long, if the start is more than an hour away. */
const GRACE_MS = 10 * 60_000;
const inGrace = (d: AppointmentDoc, now = Date.now()) => now - new Date(d.createdAt).getTime() < GRACE_MS && new Date(d.startAt).getTime() - now > 3_600_000;
const CHANNEL_LABEL: Record<ConsultChannel, string> = { chat: "chat", call: "call", video: "video call" };
const rupees = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const clock = (t: number) => new Date(t).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });

/* ---------------- preferences ---------------- */

export interface AppointmentPrefs { enabled: boolean; channels: Record<ConsultChannel, boolean>; durations: number[]; maxPerDay: number; minNoticeHours: number }
const DEFAULT_PREFS: AppointmentPrefs = { enabled: false, channels: { chat: true, call: true, video: false }, durations: [15, 30], maxPerDay: 8, minNoticeHours: 2 };
const prefsOut = (d: PrefsDoc | null): AppointmentPrefs => (d ? { enabled: d.enabled, channels: { ...DEFAULT_PREFS.channels, ...(d.channels ?? {}) }, durations: d.durations?.length ? d.durations : DEFAULT_PREFS.durations, maxPerDay: d.maxPerDay ?? 8, minNoticeHours: d.minNoticeHours ?? 2 } : { ...DEFAULT_PREFS });

async function prefsOf(astrologerId: string): Promise<AppointmentPrefs> {
  const { AppointmentPrefsModel } = await M();
  return prefsOut(await AppointmentPrefsModel.findOne({ astrologerId }).lean<PrefsDoc>());
}

/** What can be booked with this astrologer right now (channels and lengths that pass every rule). */
function offer(a: Astrologer, p: AppointmentPrefs, st: Awaited<ReturnType<typeof astroSettingsService.get>>) {
  const ap = st.appointments;
  const callsOn = (c: ConsultChannel) => c === "chat" || (c === "video" ? st.calls.video : st.calls.voice);
  const channels = (["chat", "call", "video"] as ConsultChannel[]).filter((c) => p.channels[c] && a.rates[c] > 0 && callsOn(c));
  const durations = p.durations.filter((d) => ap.durations.includes(d)).sort((x, y) => x - y);
  const on = ap.enabled && p.enabled && a.status === "approved" && !a.hidden && channels.length > 0 && durations.length > 0 && (a.availability?.length ?? 0) > 0;
  return { on, channels, durations };
}

/* ---------------- views ---------------- */

export interface AppointmentView {
  id: string;
  number: string;
  status: AppointmentStatus;
  channel: ConsultChannel;
  minutes: number;
  startAt: string;
  endAt: string;
  label: string;
  pricePaise: number;
  ratePaise: number;
  astrologer: { id: string; name: string; photo: string | null; slug: string };
  customer: { name: string };
  question: string;
  cancel: AppointmentDoc["cancel"];
  refundPaise: number;
  /** What the customer may do now, with the money effect, worked out on the server. */
  policy: {
    canCancel: boolean;
    freeCancelUntil: string;
    refundIfCancelNowPaise: number;
    canReschedule: boolean;
    reschedulesLeft: number;
    joinOpensAt: string;
    noShowAt: string;
  };
  join: { open: boolean; meIn: boolean; otherIn: boolean; sessionId: string | null };
  createdAt: string;
  /** Astrologer only. */
  intake?: AppointmentDoc["intake"];
  earningPaise?: number;
  note?: string;
  pastSessions?: number;
}

function viewOf(d: AppointmentDoc, role: "customer" | "astrologer", ap: AppointmentSettings, extra: Partial<AppointmentView> = {}): AppointmentView {
  const now = Date.now();
  const start = new Date(d.startAt).getTime();
  const grace = inGrace(d, now);
  const freeUntil = grace ? Math.max(start - ap.freeCancelHours * 3_600_000, new Date(d.createdAt).getTime() + GRACE_MS) : start - ap.freeCancelHours * 3_600_000;
  const late = now > freeUntil;
  const confirmed = d.status === "confirmed";
  const joinOpens = start - ap.joinEarlyMin * 60_000;
  const seen = (iso: string | null) => !!iso && now - Date.parse(iso) < PRESENT_MS;
  const me = role === "customer" ? d.joined?.customer : d.joined?.astrologer;
  const other = role === "customer" ? d.joined?.astrologer : d.joined?.customer;
  const left = Math.max(0, ap.rescheduleLimit - (d.reschedules?.length ?? 0));
  return {
    id: String(d._id), number: d.number, status: d.status, channel: d.channel, minutes: d.minutes,
    startAt: new Date(d.startAt).toISOString(), endAt: new Date(d.endAt).toISOString(), label: istLabel(d.startAt),
    pricePaise: d.pricePaise, ratePaise: d.ratePaise, astrologer: { id: d.astrologerId, ...d.astrologer }, customer: d.customer,
    question: d.question, cancel: d.cancel, refundPaise: d.refundPaise,
    policy: {
      canCancel: confirmed && now < start,
      freeCancelUntil: new Date(freeUntil).toISOString(),
      refundIfCancelNowPaise: role === "astrologer" ? d.pricePaise : late ? Math.floor((d.pricePaise * ap.lateCancelRefundPct) / 100) : d.pricePaise,
      canReschedule: role === "customer" && confirmed && !late && left > 0,
      reschedulesLeft: left,
      joinOpensAt: new Date(joinOpens).toISOString(),
      noShowAt: new Date(start + ap.noShowMin * 60_000).toISOString(),
    },
    join: { open: (confirmed || d.status === "live") && now >= joinOpens && now <= new Date(d.endAt).getTime(), meIn: seen(me), otherIn: seen(other), sessionId: d.sessionId },
    createdAt: new Date(d.createdAt).toISOString(),
    ...(role === "astrologer" ? { intake: d.intake, earningPaise: Math.floor((d.pricePaise * (100 - d.commissionPct)) / 100), note: d.note } : {}),
    ...extra,
  };
}

/* ---------------- slots ---------------- */

export interface SlotDay { date: string; label: string; slots: { at: string; label: string }[] }

async function freeSlots(a: Astrologer, p: AppointmentPrefs, ap: AppointmentSettings, minutes: number, now = Date.now()): Promise<SlotDay[]> {
  const { AppointmentLockModel, AppointmentModel } = await M();
  const from = now + Math.max(ap.minNoticeHours, p.minNoticeHours) * 3_600_000;
  const to = now + ap.maxDaysAhead * DAY_MS;
  const locks = new Set((await AppointmentLockModel.find({ owner: `a:${a.id}`, block: { $gte: blockOf(from) - 12, $lte: blockOf(to) + 12 } }).select("block").lean<{ block: number }[]>()).map((x) => x.block));
  const perDay = new Map<string, number>();
  if (p.maxPerDay > 0) {
    const rows = await AppointmentModel.find({ astrologerId: a.id, status: { $in: ["confirmed", "live", "completed"] }, startAt: { $gte: new Date(now - DAY_MS), $lte: new Date(to + DAY_MS) } }).select("startAt").lean<{ startAt: Date }[]>();
    for (const r of rows) { const k = istDate(r.startAt); perDay.set(k, (perDay.get(k) ?? 0) + 1); }
  }
  const leaves = (a.leaves ?? []).map((l) => ({ from: l.from, to: l.to }));
  const onLeave = (date: string) => leaves.some((l) => date >= l.from && date <= l.to);
  const days: SlotDay[] = [];
  const today = istDate(now);
  for (let i = 0; i <= ap.maxDaysAhead; i++) {
    const date = addDays(today, i);
    if (onLeave(date)) continue;
    if (p.maxPerDay > 0 && (perDay.get(date) ?? 0) >= p.maxPerDay) continue;
    const wd = istWeekday(date);
    const seen = new Set<number>();
    const slots: number[] = [];
    for (const w of (a.availability ?? []).filter((x) => x.day === wd)) {
      const s = istAt(date, w.start), e = w.end === "24:00" || w.end === "00:00" ? istAt(addDays(date, 1), "00:00") : istAt(date, w.end);
      if (!(e > s)) continue;
      for (let t = Math.ceil(s / BLOCK_MS) * BLOCK_MS; t + minutes * 60_000 <= e; t += BLOCK_MS) {
        if (t < from || t > to || seen.has(t)) continue;
        if (blocksFor(t, minutes, ap.bufferMin).some((b) => locks.has(b))) continue;
        // A booking must not start inside the buffer of an earlier one (blocks before it).
        seen.add(t);
        slots.push(t);
      }
    }
    if (!slots.length) continue;
    slots.sort((x, y) => x - y);
    days.push({
      date, label: new Date(`${date}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" }),
      slots: slots.map((t) => ({ at: new Date(t).toISOString(), label: clock(t) })),
    });
  }
  return days;
}

/** Is this exact time still bookable? (re-checked on the server when booking or moving) */
async function slotOk(a: Astrologer, p: AppointmentPrefs, ap: AppointmentSettings, minutes: number, startMs: number): Promise<boolean> {
  if (startMs % BLOCK_MS !== 0) return false;
  const days = await freeSlots(a, p, ap, minutes);
  const iso = new Date(startMs).toISOString();
  return days.some((d) => d.date === istDate(startMs) && d.slots.some((s) => s.at === iso));
}

/* ---------------- locks ---------------- */

async function takeLocks(id: string, owner: string, blocks: number[], expiresAt: Date): Promise<boolean> {
  if (!blocks.length) return true;
  const { AppointmentLockModel } = await M();
  try {
    await AppointmentLockModel.insertMany(blocks.map((block) => ({ owner, block, appointmentId: id, expiresAt })), { ordered: true });
    return true;
  } catch (e) {
    if ((e as { code?: number }).code !== 11000) throw e;
    await AppointmentLockModel.deleteMany({ appointmentId: id, owner, block: { $in: blocks } });
    return false;
  }
}
async function freeLocks(id: string) {
  const { AppointmentLockModel } = await M();
  await AppointmentLockModel.deleteMany({ appointmentId: id });
}

/* ---------------- money ---------------- */

/** Give money back into the buckets it came from (promo share first in proportion). Idempotent on `key`. */
async function refund(d: AppointmentDoc, key: string, paise: number, note: string, actor: string): Promise<void> {
  if (paise <= 0) return;
  const { AppointmentModel } = await M();
  const fresh = await AppointmentModel.findById(d._id).lean<AppointmentDoc & { refunds?: { key: string }[] }>();
  if (!fresh || (fresh.refunds ?? []).some((r) => r.key === key)) return;
  const amount = Math.min(paise, fresh.pricePaise - fresh.refundPaise);
  if (amount <= 0) return;
  const total = fresh.paid.cashPaise + fresh.paid.promoPaise || fresh.pricePaise;
  const promo = Math.min(fresh.paid.promoPaise, Math.round((amount * fresh.paid.promoPaise) / total));
  const { walletService } = await import("@/modules/wallets");
  const r = await walletService.refund(fresh.customerId, `apptrefund:${String(fresh._id)}:${key}`, { cashPaise: amount - promo, promoPaise: promo }, String(fresh._id), note, actor);
  if (r.status === "insufficient") throw new Error("refund failed");
  await AppointmentModel.updateOne({ _id: fresh._id, "refunds.key": { $ne: key } }, { $inc: { refundPaise: amount }, $push: { refunds: { key, paise: amount, at: nowIso() } } });
}

/**
 * Settle a booking that ended without a talk (cancel, no-show): refund the
 * customer's share and pay the astrologer on the rest. Safe to run again.
 */
async function settle(d: AppointmentDoc, ap: AppointmentSettings): Promise<void> {
  if (d.settledAt) return;
  const { AppointmentModel } = await M();
  let refundPct = 100;
  if (d.status === "cancelled" && d.cancel?.by === "customer" && d.cancel.late) refundPct = ap.lateCancelRefundPct;
  if (d.status === "no_show_customer") refundPct = ap.customerNoShowRefundPct;
  if (d.status === "completed") refundPct = 0; // the session handled the money
  const back = Math.floor((d.pricePaise * refundPct) / 100);
  const why = d.status === "no_show_customer" ? "you did not join" : d.status === "no_show_astrologer" ? "the astrologer did not join" : d.cancel?.by === "customer" ? (d.cancel.late ? "late cancellation" : "you cancelled") : "the booking was cancelled";
  if (back > 0) await refund(d, "settle", back, `Refund for booking ${d.number} (${why})`, "System");
  const kept = d.status === "completed" ? 0 : d.pricePaise - back;
  const earning = kept > 0 ? Math.floor((kept * (100 - d.commissionPct)) / 100) : 0;
  if (earning > 0) {
    const { earningsLedger } = await import("@/modules/earnings");
    await earningsLedger.consultation({ id: `appt-${String(d._id)}`, sessionNumber: `${d.number} (${d.status === "no_show_customer" ? "customer did not join" : "late cancellation"})`, astrologerId: d.astrologerId, chargedPaise: kept, earningPaise: earning, endedAt: nowIso(), customerName: d.customer.name });
  }
  await AppointmentModel.updateOne({ _id: d._id, settledAt: null }, { $set: { settledAt: nowIso(), earningPaise: earning } });
}

/* ---------------- notifications ---------------- */

async function tellAstrologer(d: AppointmentDoc, title: string, body: string) {
  try { const { notifyPartner } = await import("@/modules/partner-notices"); await notifyPartner(d.astrologerId, { kind: "system", title, body, link: "/astrologer/appointments" }); } catch { /* best effort */ }
}
async function tellCustomer(d: AppointmentDoc, kind: string, title: string, body: string, opts: { key?: string; urgent?: boolean; sendAfter?: string; ttlSec?: number; reminder?: boolean } = {}) {
  try {
    const { pushService } = await import("@/modules/push");
    const id = String(d._id);
    await pushService.queue({
      customerId: d.customerId, key: opts.key ?? `appt:${id}:${kind}`, group: "orders", kind, title, body, url: `/appointment/${id}`,
      data: opts.reminder ? { apptReminder: id, startAt: new Date(d.startAt).toISOString() } : { appointmentId: id }, urgent: opts.urgent, inbox: !opts.reminder, tag: `appt-${id}`,
      ...(opts.sendAfter ? { sendAfter: opts.sendAfter } : {}), ttlSec: opts.ttlSec,
    });
  } catch { /* best effort */ }
}
async function queueReminders(d: AppointmentDoc, ap: AppointmentSettings) {
  const start = new Date(d.startAt).getTime();
  const what = `${CHANNEL_LABEL[d.channel]} with ${d.astrologer.name}`;
  for (const m of ap.reminderMin) {
    const at = start - m * 60_000;
    if (at < Date.now() + 60_000) continue;
    const when = m >= 1440 ? "tomorrow" : m >= 60 ? `in ${Math.round(m / 60)} hour${m >= 120 ? "s" : ""}` : `in ${m} minutes`;
    await tellCustomer(d, "appointment_reminder", `Your ${what} is ${when}`, m <= 15 ? `Tap to join at ${clock(start)}. Keep the app open.` : `${istLabel(start)} · ${d.minutes} min. Tap to see the details.`, {
      key: `appt:${String(d._id)}:rem:${start}:${m}`, sendAfter: new Date(at).toISOString(), urgent: m <= 15, reminder: true, ttlSec: Math.max(600, m * 60),
    });
  }
}

/* ---------------- the service ---------------- */

export interface BookInput { astrologerId: string; channel: ConsultChannel; minutes: number; startAt: string; question?: string; requestId: string }

async function astroById(id: string) {
  const a = await astrologerService.getInternal(id);
  return a && a.status === "approved" && !a.hidden ? a : null;
}

export const appointmentService = {
  /* ----- astrologer: preferences ----- */
  prefs: prefsOf,

  async setPrefs(astrologerId: string, input: Partial<Omit<AppointmentPrefs, "channels">> & { channels?: Partial<AppointmentPrefs["channels"]> }): Promise<Result<AppointmentPrefs>> {
    const ap = (await astroSettingsService.get()).appointments;
    const cur = await prefsOf(astrologerId);
    const next: AppointmentPrefs = {
      enabled: input.enabled ?? cur.enabled,
      channels: { chat: input.channels?.chat ?? cur.channels.chat, call: input.channels?.call ?? cur.channels.call, video: input.channels?.video ?? cur.channels.video },
      durations: input.durations ? [...new Set(input.durations)].filter((d) => ap.durations.includes(d)).sort((x, y) => x - y) : cur.durations,
      maxPerDay: input.maxPerDay ?? cur.maxPerDay,
      minNoticeHours: input.minNoticeHours ?? cur.minNoticeHours,
    };
    if (!next.durations.length) return fail(AppErrors.validation("Pick at least one length"));
    if (next.enabled && !Object.values(next.channels).some(Boolean)) return fail(AppErrors.validation("Pick at least one of chat, call or video"));
    if (next.maxPerDay < 0 || next.maxPerDay > 40) return fail(AppErrors.validation("Bookings per day: 0 to 40"));
    if (next.minNoticeHours < 0 || next.minNoticeHours > 72) return fail(AppErrors.validation("Notice: 0 to 72 hours"));
    if (next.enabled) {
      const a = await astrologerService.getInternal(astrologerId);
      if (!a?.availability?.length) return fail(AppErrors.validation("Add your weekly hours first. Customers can only book inside them.", { reason: "NO_HOURS" }));
    }
    const { AppointmentPrefsModel } = await M();
    await AppointmentPrefsModel.updateOne({ astrologerId }, { $set: { ...next, updatedAt: nowIso() } }, { upsert: true });
    return ok(next);
  },

  /* ----- public ----- */

  /** What can be booked with this astrologer, with prices. */
  async info(astrologerId: string) {
    const [a, p, st] = await Promise.all([astroById(astrologerId), prefsOf(astrologerId), astroSettingsService.get()]);
    if (!a) return { on: false, channels: [] as ConsultChannel[], durations: [] as number[], prices: {} as Record<string, number>, policy: null };
    const o = offer(a, p, st);
    const ap = st.appointments;
    const prices: Record<string, number> = {};
    for (const c of o.channels) for (const m of o.durations) prices[`${c}:${m}`] = Math.round(a.rates[c] * 100) * m;
    return {
      ...o, prices, rates: a.rates,
      policy: o.on ? { freeCancelHours: ap.freeCancelHours, lateCancelRefundPct: ap.lateCancelRefundPct, rescheduleLimit: ap.rescheduleLimit, noShowMin: ap.noShowMin, customerNoShowRefundPct: ap.customerNoShowRefundPct, joinEarlyMin: ap.joinEarlyMin, allowExtend: ap.allowExtend } : null,
    };
  },

  async slots(astrologerId: string, channel: ConsultChannel, minutes: number): Promise<Result<{ days: SlotDay[]; pricePaise: number }>> {
    const [a, p, st] = await Promise.all([astroById(astrologerId), prefsOf(astrologerId), astroSettingsService.get()]);
    if (!a) return fail(AppErrors.notFound("This astrologer is not available"));
    const o = offer(a, p, st);
    if (!o.on) return fail(AppErrors.validation(`${a.displayName} is not taking bookings right now.`, { reason: "OFF" }));
    if (!o.channels.includes(channel) || !o.durations.includes(minutes)) return fail(AppErrors.validation("Pick one of the options shown.", { reason: "BAD_OPTION" }));
    return ok({ days: await freeSlots(a, p, st.appointments, minutes), pricePaise: Math.round(a.rates[channel] * 100) * minutes });
  },

  /* ----- customer ----- */

  async book(customerId: string, input: BookInput): Promise<Result<AppointmentView>> {
    const st = await astroSettingsService.get();
    const ap = st.appointments;
    const { AppointmentModel } = await M();
    const again = await AppointmentModel.findOne({ customerId, requestId: input.requestId }).lean<AppointmentDoc>();
    if (again && again.status !== "failed") return ok(viewOf(again, "customer", ap));

    const a = await astroById(input.astrologerId);
    if (!a) return fail(AppErrors.notFound("This astrologer is not available"));
    const p = await prefsOf(a.id);
    const o = offer(a, p, st);
    if (!o.on) return fail(AppErrors.validation(`${a.displayName} is not taking bookings right now.`, { reason: "OFF" }));
    if (!o.channels.includes(input.channel) || !o.durations.includes(input.minutes)) return fail(AppErrors.validation("Pick one of the options shown.", { reason: "BAD_OPTION" }));
    const startMs = Date.parse(input.startAt);
    if (!Number.isFinite(startMs) || !(await slotOk(a, p, ap, input.minutes, startMs))) return fail(AppErrors.conflict("This time was just taken or is no longer open. Please pick another.", { reason: "SLOT_TAKEN" }));
    const active = await AppointmentModel.countDocuments({ customerId, status: { $in: OPEN }, endAt: { $gt: new Date() } });
    if (active >= ap.maxActivePerCustomer) return fail(AppErrors.validation(`You already have ${active} upcoming bookings. Finish or cancel one to book another.`, { reason: "TOO_MANY" }));
    {
      const { ConsultBlockModel } = await import("@/modules/consultations/consult.model");
      if (await ConsultBlockModel.exists({ astrologerId: a.id, customerId })) return fail(AppErrors.validation(`${a.displayName} is not taking bookings right now.`, { reason: "OFF" }));
    }
    const { customerService } = await import("@/modules/customers");
    const c = await customerService.getById(customerId);
    if (!c.ok) return fail(AppErrors.unauthorized("Please sign in again"));
    const ratePaise = Math.round(a.rates[input.channel] * 100);
    const price = ratePaise * input.minutes;
    const { walletService } = await import("@/modules/wallets");
    const bal = await walletService.balance(customerId);
    if (bal.cashPaise + bal.promoPaise < price) return fail(AppErrors.validation(`You need ${rupees(price)} in your wallet for this booking.`, { reason: "LOW_BALANCE", needPaise: price, balancePaise: bal.cashPaise + bal.promoPaise }));

    let intake: AppointmentDoc["intake"] = null;
    try {
      const { astroProfileService } = await import("@/modules/astro-profiles");
      const pr = await astroProfileService.getPrimary(customerId);
      if (pr.ok && pr.value) intake = { name: pr.value.fullName, dob: pr.value.dob, birthTime: pr.value.birthTime ?? "", birthPlace: pr.value.birthPlace ?? "", gender: pr.value.gender ?? "" };
    } catch { /* optional */ }

    // 1. Hold the time for the astrologer (with the buffer) and for the customer.
    const id = again ? String(again._id) : new mongoose.Types.ObjectId().toHexString();
    const endMs = startMs + input.minutes * 60_000;
    const lockTill = new Date(endMs + DAY_MS);
    if (!(await takeLocks(id, `a:${a.id}`, blocksFor(startMs, input.minutes, ap.bufferMin), lockTill))) return fail(AppErrors.conflict("This time was just taken. Please pick another.", { reason: "SLOT_TAKEN" }));
    if (!(await takeLocks(id, `c:${customerId}`, blocksFor(startMs, input.minutes, 0), lockTill))) {
      await freeLocks(id);
      return fail(AppErrors.conflict("You already have a booking at this time.", { reason: "OVERLAP" }));
    }
    // 2. The row (not confirmed yet), then the money, then confirm. A crash in between is healed by the sweep.
    const { maskContacts } = await import("@/modules/consultations/consult.mask");
    const now = new Date();
    if (!again) {
      try {
        await AppointmentModel.create({
          _id: id, number: `BK-${now.getFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`, requestId: input.requestId,
          customerId, customer: { name: (c.value.name || "Customer").split(" ")[0].slice(0, 40) },
          astrologerId: a.id, astrologer: { name: a.displayName, photo: a.photo ?? null, slug: a.slug },
          channel: input.channel, minutes: input.minutes, startAt: new Date(startMs), endAt: new Date(endMs),
          ratePaise, pricePaise: price, commissionPct: a.commissionPct ?? st.commissionPct,
          question: maskContacts((input.question ?? "").trim().slice(0, 500)).text, intake,
          paid: { cashPaise: 0, promoPaise: 0 }, walletKey: `appt:${id}`, status: "failed", cancel: null, refundPaise: 0, earningPaise: 0,
          joined: { customer: null, astrologer: null }, sessionId: null, sessionIds: [], reschedules: [], note: "", settledAt: null,
        });
      } catch (e) {
        await freeLocks(id);
        if ((e as { code?: number }).code === 11000) return fail(AppErrors.conflict("Please try again.", { reason: "RETRY" }));
        throw e;
      }
    } else {
      await AppointmentModel.updateOne({ _id: id }, { $set: { channel: input.channel, minutes: input.minutes, startAt: new Date(startMs), endAt: new Date(endMs), ratePaise, pricePaise: price } });
    }
    const charged = await walletService.charge(customerId, `appt:${id}`, price, id, `Booked ${CHANNEL_LABEL[input.channel]} with ${a.displayName} · ${istLabel(startMs)} · ${input.minutes} min`);
    if (charged.status === "insufficient") {
      await freeLocks(id);
      return fail(AppErrors.validation(`You need ${rupees(price)} in your wallet for this booking.`, { reason: "LOW_BALANCE", needPaise: price, balancePaise: charged.balance.cashPaise + charged.balance.promoPaise }));
    }
    const txn = charged.txn;
    const done = await AppointmentModel.findOneAndUpdate(
      { _id: id, status: "failed" },
      { $set: { status: "confirmed", paid: { cashPaise: Math.abs(txn?.cashPaise ?? price), promoPaise: Math.abs(txn?.promoPaise ?? 0) } } },
      { returnDocument: "after" },
    ).lean<AppointmentDoc>();
    const d = done ?? (await AppointmentModel.findById(id).lean<AppointmentDoc>())!;
    if (done) {
      await queueReminders(d, ap);
      await tellCustomer(d, "appointment_booked", `Booked: ${CHANNEL_LABEL[d.channel]} with ${d.astrologer.name}`, `${istLabel(d.startAt)} · ${d.minutes} min · ${rupees(d.pricePaise)} paid from your wallet.`);
      await tellAstrologer(d, `New booking: ${d.customer.name}, ${istLabel(d.startAt)}`, `${d.minutes} min ${CHANNEL_LABEL[d.channel]}${d.question ? `. Question: ${d.question.slice(0, 120)}` : ""}`);
    }
    return ok(viewOf(d, "customer", ap));
  },

  async mine(customerId: string, scope: "upcoming" | "past", before?: string) {
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    const now = new Date();
    const q: Record<string, unknown> = { customerId, status: { $ne: "failed" } };
    if (scope === "upcoming") Object.assign(q, { status: { $in: OPEN }, endAt: { $gt: new Date(now.getTime() - 2 * 3_600_000) } });
    else Object.assign(q, { $or: [{ status: { $in: FINAL } }, { endAt: { $lte: new Date(now.getTime() - 2 * 3_600_000) } }], ...(before && !Number.isNaN(Date.parse(before)) ? { startAt: { $lt: new Date(before) } } : {}) });
    const rows = await AppointmentModel.find(q).sort({ startAt: scope === "upcoming" ? 1 : -1 }).limit(31).lean<AppointmentDoc[]>();
    for (const r of rows) if (OPEN.includes(r.status)) await this.sweepOne(r).catch(() => undefined);
    const items = rows.slice(0, 30).map((r) => viewOf(r, "customer", ap));
    return { items, nextBefore: scope === "past" && rows.length > 30 ? items[items.length - 1].startAt : null };
  },

  async get(who: { customerId?: string; astrologerId?: string }, id: string): Promise<Result<AppointmentView>> {
    if (!isOid(id)) return fail(AppErrors.notFound("Booking not found"));
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    let d = await AppointmentModel.findById(id).lean<AppointmentDoc>();
    const role = d && who.customerId && d.customerId === who.customerId ? "customer" : d && who.astrologerId && d.astrologerId === who.astrologerId ? "astrologer" : null;
    if (!d || !role || d.status === "failed") return fail(AppErrors.notFound("Booking not found"));
    if (OPEN.includes(d.status)) d = (await this.sweepOne(d)) ?? d;
    return ok(viewOf(d, role, ap, role === "astrologer" ? { pastSessions: await pastSessions(d) } : {}));
  },

  async cancel(who: { customerId?: string; astrologerId?: string; admin?: string }, id: string, reason: string): Promise<Result<AppointmentView>> {
    if (!isOid(id)) return fail(AppErrors.notFound("Booking not found"));
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    const d = await AppointmentModel.findById(id).lean<AppointmentDoc>();
    const by: CancelBy | null = !d ? null : who.admin ? "admin" : who.customerId && d.customerId === who.customerId ? "customer" : who.astrologerId && d.astrologerId === who.astrologerId ? "astrologer" : null;
    if (!d || !by || d.status === "failed") return fail(AppErrors.notFound("Booking not found"));
    if (d.status !== "confirmed") return fail(AppErrors.validation(d.status === "live" ? "This booking is going on now." : "This booking can no longer be cancelled.", { reason: "NOT_CANCELLABLE" }));
    const start = new Date(d.startAt).getTime();
    if (by !== "admin" && Date.now() >= start) return fail(AppErrors.validation("The booked time has started. Please join instead.", { reason: "STARTED" }));
    if (by === "astrologer" && reason.trim().length < 5) return fail(AppErrors.validation("Please tell the customer why (at least 5 characters)."));
    const late = by === "customer" && Date.now() > start - ap.freeCancelHours * 3_600_000 && !inGrace(d);
    const done = await AppointmentModel.findOneAndUpdate({ _id: id, status: "confirmed" }, { $set: { status: "cancelled", cancel: { by, reason: reason.trim().slice(0, 300), at: nowIso(), late } } }, { returnDocument: "after" }).lean<AppointmentDoc>();
    if (!done) return fail(AppErrors.conflict("This booking just changed. Please reload."));
    await freeLocks(id);
    await settle(done, ap).catch(() => undefined); // the sweep retries on failure
    const fresh = (await AppointmentModel.findById(id).lean<AppointmentDoc>()) ?? done;
    if (by !== "customer") await tellCustomer(fresh, "appointment_cancelled", `Booking cancelled: ${fresh.astrologer.name}`, `${by === "astrologer" ? "The astrologer" : "AstroUnkle support"} cancelled your ${istLabel(fresh.startAt)} booking${reason.trim() ? `: ${reason.trim().slice(0, 100)}` : ""}. ${rupees(fresh.pricePaise)} is back in your wallet.`, { urgent: true });
    if (by !== "astrologer") await tellAstrologer(fresh, `Booking cancelled: ${fresh.customer.name}, ${istLabel(fresh.startAt)}`, by === "customer" ? `The customer cancelled${late && fresh.earningPaise ? `. You get ${rupees(fresh.earningPaise)} for the late cancellation.` : "."}` : "Cancelled by AstroUnkle support.");
    if (by === "admin" || by === "astrologer") {
      const { auditService } = await import("@/modules/audit");
      await auditService.record({ action: "status", entity: "consultation", entityId: id, entityLabel: fresh.number, summary: `Booking ${fresh.number} cancelled by ${by}: ${reason.trim().slice(0, 100)}`, actor: who.admin ?? "Astrologer" }).catch(() => undefined);
    }
    return ok(viewOf(fresh, by === "astrologer" ? "astrologer" : "customer", ap));
  },

  async reschedule(customerId: string, id: string, startAt: string): Promise<Result<AppointmentView>> {
    if (!isOid(id)) return fail(AppErrors.notFound("Booking not found"));
    const st = await astroSettingsService.get();
    const ap = st.appointments;
    const { AppointmentModel, AppointmentLockModel } = await M();
    const d = await AppointmentModel.findOne({ _id: id, customerId }).lean<AppointmentDoc>();
    if (!d || d.status === "failed") return fail(AppErrors.notFound("Booking not found"));
    const v = viewOf(d, "customer", ap);
    if (!v.policy.canReschedule) return fail(AppErrors.validation(v.policy.reschedulesLeft === 0 ? "This booking was already moved. You can cancel it instead." : `Bookings can be moved up to ${ap.freeCancelHours} hours before the start.`, { reason: "NOT_MOVABLE" }));
    const a = await astroById(d.astrologerId);
    if (!a) return fail(AppErrors.notFound("This astrologer is not available"));
    const p = await prefsOf(a.id);
    const newStart = Date.parse(startAt);
    if (!Number.isFinite(newStart) || newStart === new Date(d.startAt).getTime()) return fail(AppErrors.validation("Pick a different time."));
    // The slot check ignores this booking's own locks (they may overlap the new time).
    const own = new Set((await AppointmentLockModel.find({ appointmentId: id, owner: `a:${a.id}` }).select("block").lean<{ block: number }[]>()).map((x) => x.block));
    await AppointmentLockModel.deleteMany({ appointmentId: id, owner: `a:${a.id}` });
    const okSlot = await slotOk(a, p, ap, d.minutes, newStart).catch(() => false);
    const lockTill = new Date(newStart + d.minutes * 60_000 + DAY_MS);
    const restore = () => takeLocks(id, `a:${a.id}`, [...own], new Date(new Date(d.endAt).getTime() + DAY_MS)).catch(() => undefined);
    if (!okSlot || !(await takeLocks(id, `a:${a.id}`, blocksFor(newStart, d.minutes, ap.bufferMin), lockTill))) { await restore(); return fail(AppErrors.conflict("This time was just taken. Please pick another.", { reason: "SLOT_TAKEN" })); }
    await AppointmentLockModel.deleteMany({ appointmentId: id, owner: `c:${customerId}` });
    if (!(await takeLocks(id, `c:${customerId}`, blocksFor(newStart, d.minutes, 0), lockTill))) {
      await AppointmentLockModel.deleteMany({ appointmentId: id, owner: `a:${a.id}` });
      await restore();
      await takeLocks(id, `c:${customerId}`, blocksFor(new Date(d.startAt).getTime(), d.minutes, 0), new Date(new Date(d.endAt).getTime() + DAY_MS)).catch(() => undefined);
      return fail(AppErrors.conflict("You already have a booking at this time.", { reason: "OVERLAP" }));
    }
    const moved = await AppointmentModel.findOneAndUpdate(
      { _id: id, status: "confirmed", startAt: d.startAt },
      { $set: { startAt: new Date(newStart), endAt: new Date(newStart + d.minutes * 60_000), joined: { customer: null, astrologer: null } }, $push: { reschedules: { from: new Date(d.startAt).toISOString(), to: new Date(newStart).toISOString(), at: nowIso(), by: "customer" } } },
      { returnDocument: "after" },
    ).lean<AppointmentDoc>();
    if (!moved) return fail(AppErrors.conflict("This booking just changed. Please reload."));
    await queueReminders(moved, ap);
    await tellAstrologer(moved, `Booking moved: ${moved.customer.name}`, `From ${istLabel(d.startAt)} to ${istLabel(moved.startAt)} · ${moved.minutes} min ${CHANNEL_LABEL[moved.channel]}.`);
    return ok(viewOf(moved, "customer", ap));
  },

  /**
   * Waiting room: a side taps "Join" (and keeps polling every few seconds).
   * When both are in, the session opens. Returns the session id once open.
   */
  async join(who: { customerId?: string; astrologerId?: string }, id: string): Promise<Result<AppointmentView>> {
    if (!isOid(id)) return fail(AppErrors.notFound("Booking not found"));
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    let d = await AppointmentModel.findById(id).lean<AppointmentDoc>();
    const role = d && who.customerId && d.customerId === who.customerId ? "customer" : d && who.astrologerId && d.astrologerId === who.astrologerId ? "astrologer" : null;
    if (!d || !role || d.status === "failed") return fail(AppErrors.notFound("Booking not found"));
    d = (await this.sweepOne(d)) ?? d;
    if (!OPEN.includes(d.status)) return ok(viewOf(d, role, ap));
    const now = Date.now();
    const start = new Date(d.startAt).getTime();
    if (now < start - ap.joinEarlyMin * 60_000) return fail(AppErrors.validation(`You can join from ${clock(start - ap.joinEarlyMin * 60_000)}.`, { reason: "TOO_EARLY" }));
    if (d.status === "live" && d.sessionId) return ok(viewOf(d, role, ap));
    const first = !(role === "customer" ? d.joined?.customer : d.joined?.astrologer);
    d = (await AppointmentModel.findOneAndUpdate({ _id: id }, { $set: { [`joined.${role}`]: nowIso() } }, { returnDocument: "after" }).lean<AppointmentDoc>()) ?? d;
    if (first && role === "astrologer") await tellCustomer(d, "appointment_waiting", `${d.astrologer.name} is waiting for you`, `Your booked ${CHANNEL_LABEL[d.channel]} is ready. Tap to join now.`, { key: `appt:${id}:waiting:${d.sessionIds.length}`, urgent: true, ttlSec: ap.noShowMin * 60 });
    const other = role === "customer" ? d.joined?.astrologer : d.joined?.customer;
    if (!other || now - Date.parse(other) > PRESENT_MS) return ok(viewOf(d, role, ap));
    // Both are here: open the session (a second tap or the other side gets the same one).
    const { consultService } = await import("@/modules/consultations");
    const s = await consultService.startBooked({
      appointmentId: id, attempt: d.sessionIds.length, channel: d.channel, customerId: d.customerId, customerName: d.customer.name,
      astrologerId: d.astrologerId, astrologer: d.astrologer, intake: d.intake, question: d.question,
      ratePaise: d.ratePaise, commissionPct: d.commissionPct, minutes: d.minutes,
    });
    if (!s.ok) return fail(s.error);
    d = (await AppointmentModel.findOneAndUpdate({ _id: id, status: { $in: OPEN } }, { $set: { status: "live", sessionId: s.value.id }, $addToSet: { sessionIds: s.value.id } }, { returnDocument: "after" }).lean<AppointmentDoc>()) ?? d;
    return ok(viewOf(d, role, ap));
  },

  /** The consult session of a booking ended (called by the consult engine). */
  async onSessionEnded(s: { id: string; appointmentId?: string | null; minutesCharged: number; endReason: string | null; prepaidUnusedRefundPaise?: number }): Promise<void> {
    if (!s.appointmentId || !isOid(s.appointmentId)) return;
    const { AppointmentModel } = await M();
    if (s.minutesCharged === 0) {
      // They never really talked (the call did not connect…): back to waiting, they can join again until the no-show time.
      await AppointmentModel.updateOne({ _id: s.appointmentId, status: "live", sessionId: s.id }, { $set: { status: "confirmed", sessionId: null, joined: { customer: null, astrologer: null } } });
      return;
    }
    const d = await AppointmentModel.findOneAndUpdate({ _id: s.appointmentId, status: { $in: OPEN } }, { $set: { status: "completed", sessionId: null } }, { returnDocument: "after" }).lean<AppointmentDoc>();
    const cur = d ?? (await AppointmentModel.findById(s.appointmentId).lean<AppointmentDoc>());
    if (!cur) return;
    await freeLocks(String(cur._id)).catch(() => undefined);
    if ((s.prepaidUnusedRefundPaise ?? 0) > 0) await refund(cur, `unused:${s.id}`, s.prepaidUnusedRefundPaise!, `Refund for unused booked minutes (${cur.number})`, "System").catch(() => undefined);
    await AppointmentModel.updateOne({ _id: cur._id, settledAt: null }, { $set: { settledAt: nowIso() } });
  },

  /** Instant chats and calls wait when a booking is about to start (or is waiting for its people). */
  async busyFor(astrologerId: string): Promise<{ startAt: string } | null> {
    const ap = (await astroSettingsService.get()).appointments;
    if (!ap.enabled) return null;
    const { AppointmentModel } = await M();
    const now = Date.now();
    const d = await AppointmentModel.findOne({ astrologerId, status: "confirmed", startAt: { $lte: new Date(now + ap.guardMin * 60_000), $gte: new Date(now - ap.noShowMin * 60_000) } }).select("startAt").lean<{ startAt: Date }>();
    return d ? { startAt: new Date(d.startAt).toISOString() } : null;
  },

  /** Can a booked session go on past its minutes? (the astrologer has no booking soon) */
  async canExtend(astrologerId: string, appointmentId: string): Promise<boolean> {
    const ap = (await astroSettingsService.get()).appointments;
    if (!ap.allowExtend) return false;
    const { AppointmentModel } = await M();
    const soon = await AppointmentModel.exists({ astrologerId, _id: { $ne: appointmentId }, status: "confirmed", startAt: { $lte: new Date(Date.now() + (ap.guardMin + 15) * 60_000) } });
    return !soon;
  },

  /* ----- astrologer ----- */

  async forAstrologer(astrologerId: string, scope: "upcoming" | "past", before?: string) {
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    const now = Date.now();
    const q: Record<string, unknown> = { astrologerId, status: { $ne: "failed" } };
    if (scope === "upcoming") Object.assign(q, { status: { $in: OPEN }, endAt: { $gt: new Date(now - 2 * 3_600_000) } });
    else Object.assign(q, { status: { $in: FINAL }, ...(before && !Number.isNaN(Date.parse(before)) ? { startAt: { $lt: new Date(before) } } : {}) });
    const rows = await AppointmentModel.find(q).sort({ startAt: scope === "upcoming" ? 1 : -1 }).limit(scope === "upcoming" ? 100 : 31).lean<AppointmentDoc[]>();
    for (const r of rows) if (OPEN.includes(r.status)) await this.sweepOne(r).catch(() => undefined);
    const items = (scope === "past" ? rows.slice(0, 30) : rows).map((r) => viewOf(r, "astrologer", ap));
    const [summary] = await AppointmentModel.aggregate<{ upcoming: number; completed: number; noShow: number; cancelled: number; earned: number }>([
      { $match: { astrologerId, startAt: { $gte: new Date(now - 30 * DAY_MS) } } },
      { $group: { _id: null, upcoming: { $sum: { $cond: [{ $in: ["$status", OPEN] }, 1, 0] } }, completed: { $sum: { $cond: [{ $eq: ["$status", "completed"] }, 1, 0] } }, noShow: { $sum: { $cond: [{ $eq: ["$status", "no_show_customer"] }, 1, 0] } }, cancelled: { $sum: { $cond: [{ $eq: ["$status", "cancelled"] }, 1, 0] } }, earned: { $sum: "$earningPaise" } } },
    ]);
    return { items, nextBefore: scope === "past" && rows.length > 30 ? items[items.length - 1].startAt : null, summary: summary ?? { upcoming: 0, completed: 0, noShow: 0, cancelled: 0, earned: 0 } };
  },

  async setNote(astrologerId: string, id: string, note: string): Promise<Result<{ ok: true }>> {
    if (!isOid(id)) return fail(AppErrors.notFound("Booking not found"));
    const { AppointmentModel } = await M();
    const r = await AppointmentModel.updateOne({ _id: id, astrologerId }, { $set: { note: note.slice(0, 1000) } });
    return r.matchedCount ? ok({ ok: true }) : fail(AppErrors.notFound("Booking not found"));
  },

  /* ----- admin ----- */

  async adminList(f: { status?: string; astrologerId?: string; before?: string }) {
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    const q: Record<string, unknown> = { status: f.status && f.status !== "all" ? f.status : { $ne: "failed" } };
    if (f.astrologerId) q.astrologerId = f.astrologerId;
    if (f.before && !Number.isNaN(Date.parse(f.before))) q.startAt = { $lt: new Date(f.before) };
    const rows = await AppointmentModel.find(q).sort({ startAt: -1 }).limit(51).lean<AppointmentDoc[]>();
    const items = rows.slice(0, 50).map((r) => ({ ...viewOf(r, "astrologer", ap), customerId: r.customerId, paid: r.paid, settledAt: r.settledAt, reschedules: r.reschedules, sessionIds: r.sessionIds }));
    let stats = null;
    if (!f.before) {
      const since = new Date(Date.now() - 30 * DAY_MS);
      const agg = await AppointmentModel.aggregate<{ _id: string; n: number; gross: number; refund: number }>([{ $match: { createdAt: { $gte: since }, status: { $ne: "failed" } } }, { $group: { _id: "$status", n: { $sum: 1 }, gross: { $sum: "$pricePaise" }, refund: { $sum: "$refundPaise" } } }]);
      const by = Object.fromEntries(agg.map((x) => [x._id, x.n])) as Record<string, number>;
      stats = { byStatus: by, total: agg.reduce((s, x) => s + x.n, 0), grossPaise: agg.reduce((s, x) => s + x.gross, 0), refundPaise: agg.reduce((s, x) => s + x.refund, 0) };
    }
    return { items, nextBefore: rows.length > 50 ? items[items.length - 1].startAt : null, stats };
  },

  /* ----- sweep ----- */

  /** Bring one booking up to date: no-shows, a session that ended, a payment that did not finish, settlement. */
  async sweepOne(d: AppointmentDoc): Promise<AppointmentDoc | null> {
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    const id = String(d._id);
    const now = Date.now();
    if (d.status === "failed") {
      if (now - new Date(d.createdAt).getTime() < 2 * 60_000) return d;
      const { walletService } = await import("@/modules/wallets");
      const paid = (await walletService.txnsByRef(id)).find((t) => t.key === d.walletKey);
      if (paid) return AppointmentModel.findOneAndUpdate({ _id: id, status: "failed" }, { $set: { status: "confirmed", paid: { cashPaise: Math.abs(paid.cashPaise), promoPaise: Math.abs(paid.promoPaise) } } }, { returnDocument: "after" }).lean<AppointmentDoc>();
      await freeLocks(id);
      return d;
    }
    if (d.status === "live" && d.sessionId) {
      const { consultService } = await import("@/modules/consultations");
      const s = await consultService.sessionState(d.sessionId);
      if (s && s.ended) await this.onSessionEnded({ id: d.sessionId, appointmentId: id, minutesCharged: s.minutesCharged, endReason: s.endReason, prepaidUnusedRefundPaise: s.prepaidUnusedRefundPaise });
      return AppointmentModel.findById(id).lean<AppointmentDoc>();
    }
    if (d.status === "confirmed" && now > new Date(d.startAt).getTime() + ap.noShowMin * 60_000) {
      const c = !!d.joined?.customer, a = !!d.joined?.astrologer;
      const status: AppointmentStatus = a && !c ? "no_show_customer" : "no_show_astrologer";
      const done = await AppointmentModel.findOneAndUpdate({ _id: id, status: "confirmed" }, { $set: { status, cancel: { by: "system", reason: c && a ? "Could not connect" : a ? "The customer did not join" : c ? "The astrologer did not join" : "Nobody joined", at: nowIso(), late: false } } }, { returnDocument: "after" }).lean<AppointmentDoc>();
      if (!done) return AppointmentModel.findById(id).lean<AppointmentDoc>();
      await freeLocks(id);
      await settle(done, ap).catch(() => undefined);
      const fresh = (await AppointmentModel.findById(id).lean<AppointmentDoc>()) ?? done;
      if (status === "no_show_astrologer") {
        await tellCustomer(fresh, "appointment_missed", `${fresh.astrologer.name} could not join`, `Sorry. ${rupees(fresh.pricePaise)} is back in your wallet. You can book another time.`, { urgent: true });
        await tellAstrologer(fresh, `Missed booking: ${fresh.customer.name}`, `You did not join the ${istLabel(fresh.startAt)} booking. The customer got a full refund.`);
        if (a || !c) await astrologerService.recordMissed(fresh.astrologerId).catch(() => undefined);
      } else {
        await tellCustomer(fresh, "appointment_missed", "You missed your booking", `${fresh.astrologer.name} waited for you. ${rupees(fresh.refundPaise)} is back in your wallet.`);
        await tellAstrologer(fresh, `The customer did not join: ${fresh.customer.name}`, `You get ${rupees(fresh.earningPaise)} for the ${istLabel(fresh.startAt)} booking.`);
      }
      return fresh;
    }
    if (FINAL.includes(d.status) && !d.settledAt && d.status !== "completed") { await settle(d, ap).catch(() => undefined); return AppointmentModel.findById(id).lean<AppointmentDoc>(); }
    return d;
  },

  async sweep(): Promise<{ checked: number }> {
    const ap = (await astroSettingsService.get()).appointments;
    const { AppointmentModel } = await M();
    const now = Date.now();
    const rows = await AppointmentModel.find({
      $or: [
        { status: "confirmed", startAt: { $lte: new Date(now - ap.noShowMin * 60_000) } },
        { status: "live" },
        { status: "failed", createdAt: { $lte: new Date(now - 2 * 60_000), $gte: new Date(now - DAY_MS) } },
        { status: { $in: FINAL.filter((x) => x !== "completed") }, settledAt: null },
      ],
    }).limit(200).lean<AppointmentDoc[]>();
    for (const r of rows) await this.sweepOne(r).catch(() => undefined);
    return { checked: rows.length };
  },
};

async function pastSessions(d: AppointmentDoc): Promise<number> {
  const { ConsultSessionModel } = await import("@/modules/consultations/consult.model");
  return ConsultSessionModel.countDocuments({ customerId: d.customerId, astrologerId: d.astrologerId, status: "ended", minutesCharged: { $gt: 0 } });
}

export const fmtAppointmentTime = (t: number | Date) => `${istLabel(t)} (${istHm(typeof t === "number" ? t : t.getTime())} IST)`;
