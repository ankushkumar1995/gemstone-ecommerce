import "server-only";

/**
 * Partner panel numbers, all from real data:
 *   dashboard()    today's earnings / sessions / online time, next payout,
 *                  7-day earnings, next appointments, latest reviews
 *   performance()  acceptance, first reply, rating, repeat customers, session
 *                  length, missed, complaints, online hours vs the admin's
 *                  targets (astro-settings `performance`), tier goals
 *   customers()    everyone who had a paid session, with spend, minutes,
 *                  last visit, the astrologer's private note and tags
 *
 * Customer ids never leave the server: each customer is addressed by a key
 * (HMAC of astrologer + customer), and names are "First L.".
 */

import { createHmac } from "node:crypto";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { env } from "@/core/config/env";
import { cache } from "@/core/cache";
import { astroSettingsService } from "@/modules/astro-settings/astro-settings";
import { istDay, istDayStart, onlineDays } from "./online";

type Doc = Record<string, unknown>;
const DAY = 86_400_000;
const EARN_TYPES_EXCLUDED = ["payout", "payout_reversal"];

const pepper = () => (env.ADMIN_SESSION_SECRET || "astrounkle-dev-only-partner-customer-key") + "::partner-customer";
export const customerKey = (astrologerId: string, customerId: string) => createHmac("sha256", pepper()).update(`${astrologerId}|${customerId}`).digest("hex").slice(0, 24);
/** "Rahul Sharma" → "Rahul S." */
export const shortName = (n: unknown) => {
  const parts = String(n ?? "").trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "Customer";
  return parts.length > 1 ? `${parts[0].slice(0, 30)} ${parts[1][0].toUpperCase()}.` : parts[0].slice(0, 30);
};
const cityOf = (place: unknown) => String(place ?? "").split(",")[0].trim().slice(0, 40);

async function db() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  const m = await connectMongoose();
  const [consult, earnings, appts, notes] = await Promise.all([
    import("@/modules/consultations/consult.model"),
    import("@/modules/earnings/earnings.model"),
    import("@/modules/appointments/appointment.model"),
    import("./online.model"),
  ]);
  return { m, ...consult, ...earnings, ...appts, ...notes };
}

/* ---------------- dashboard ---------------- */

export interface PartnerDashboard {
  today: { earnedPaise: number; sessions: number; onlineSec: number };
  payout: { openPaise: number | null; openStatus: string | null; availablePaise: number; onHoldPaise: number; minPayoutPaise: number };
  week: { day: string; paise: number }[];
  appointments: { id: string; name: string; channel: string; startAt: string; minutes: number; status: string }[];
  reviews: { id: string; name: string; stars: number; text: string; at: string }[];
}

/* ---------------- performance ---------------- */

export type KpiKey = "acceptancePct" | "replySec" | "rating" | "repeatPct" | "avgMinutes" | "missed7d" | "complaints30d" | "onlineHours7d";
export interface Kpi { key: KpiKey; value: number | null; target: number; better: "higher" | "lower"; onTrack: boolean | null; basis: string }
export interface PartnerPerformance {
  kpis: Kpi[];
  /** % of the KPIs with enough data that are on target; null when none has data yet. */
  score: number | null;
  online7d: { day: string; hours: number }[];
  totals: { sessions30d: number; minutes30d: number; customers90d: number };
  tiers: { name: string; minRating: number; minSessions: number; minAcceptancePct: number; feePct: number; qualifies: boolean }[];
  /** Highest tier the numbers meet today (null when no tiers are set). */
  tier: string | null;
  commissionPct: number;
}

/* ---------------- customers ---------------- */

export interface PartnerCustomerRow {
  key: string; name: string; city: string; sessions: number; minutes: number; spentPaise: number; earnedPaise: number;
  firstAt: string; lastAt: string; lastRating: number | null; channels: string[]; tags: string[]; hasNote: boolean; blocked: boolean;
}
export interface PartnerCustomerDetail extends PartnerCustomerRow {
  note: string;
  blockId: string | null;
  history: { id: string; number: string; channel: string; at: string; minutes: number; earnedPaise: number; question: string; stars: number | null }[];
}

interface Agg { _id: string; sessions: number; minutes: number; charged: number; refunded: number; earned: number; firstAt: string; lastAt: string; name: string; place: string; stars: number | null; channels: string[] }

async function aggregateCustomers(astrologerId: string, customerId?: string): Promise<Agg[]> {
  const { ConsultSessionModel } = await db();
  return ConsultSessionModel.aggregate<Agg>([
    { $match: { astrologerId, status: "ended", acceptedAt: { $ne: null }, ...(customerId ? { customerId } : {}) } },
    { $sort: { requestedAt: 1 } },
    {
      $group: {
        _id: "$customerId",
        sessions: { $sum: 1 },
        minutes: { $sum: { $add: [{ $ifNull: ["$minutesCharged", 0] }, { $ifNull: ["$freeUsed", 0] }] } },
        charged: { $sum: { $ifNull: ["$chargedPaise", 0] } },
        refunded: { $sum: { $ifNull: ["$refundedPaise", 0] } },
        earned: { $sum: { $ifNull: ["$earningPaise", 0] } },
        firstAt: { $min: "$requestedAt" },
        lastAt: { $max: { $ifNull: ["$endedAt", "$requestedAt"] } },
        name: { $last: "$customer.name" },
        place: { $last: "$intake.birthPlace" },
        stars: { $last: "$rating.stars" },
        channels: { $addToSet: "$channel" },
      },
    },
    { $sort: { lastAt: -1 } },
    { $limit: 2000 },
  ]);
}

async function findCustomerId(astrologerId: string, key: string): Promise<string | null> {
  if (!/^[a-f0-9]{24}$/.test(key)) return null;
  const { ConsultSessionModel } = await db();
  const ids = await ConsultSessionModel.distinct("customerId", { astrologerId, status: "ended" });
  return (ids as string[]).find((id) => customerKey(astrologerId, id) === key) ?? null;
}

export const partnerInsightsService = {
  async dashboard(astrologerId: string, presence: { online: boolean; lastHeartbeatAt?: string | null }): Promise<PartnerDashboard> {
    const { ConsultSessionModel, AstroLedgerModel, AstroPayoutModel, AppointmentModel } = await db();
    const now = Date.now();
    const today = istDay(now);
    const todayStart = new Date(istDayStart(today)).toISOString();
    const weekStartDay = istDay(now - 6 * DAY);
    const weekStart = new Date(istDayStart(weekStartDay)).toISOString();

    const [ledger, sessions, online, openPayout, appts] = await Promise.all([
      AstroLedgerModel.find({ astrologerId, at: { $gte: weekStart }, type: { $nin: EARN_TYPES_EXCLUDED } }).select("netPaise at").lean<{ netPaise: number; at: string }[]>(),
      ConsultSessionModel.countDocuments({ astrologerId, status: "ended", acceptedAt: { $ne: null }, endedAt: { $gte: todayStart } }),
      onlineDays(astrologerId, 1, presence),
      AstroPayoutModel.findOne({ astrologerId, status: { $in: ["requested", "approved", "processing"] } }).sort({ createdAt: -1 }).select("amountPaise status").lean<{ amountPaise: number; status: string }>(),
      AppointmentModel.find({ astrologerId, status: { $in: ["confirmed", "live"] }, endAt: { $gt: new Date(now) } }).sort({ startAt: 1 }).limit(3).lean<{ _id: unknown; customer?: { name?: string }; channel: string; startAt: Date; minutes: number; status: string }[]>(),
    ]);

    const byDay = new Map<string, number>();
    for (const r of ledger) { const d = istDay(Date.parse(r.at)); byDay.set(d, (byDay.get(d) ?? 0) + (r.netPaise ?? 0)); }
    const week = Array.from({ length: 7 }, (_, i) => { const d = istDay(now - (6 - i) * DAY); return { day: d, paise: byDay.get(d) ?? 0 }; });

    const { earningsService } = await import("@/modules/earnings");
    const { consultService } = await import("@/modules/consultations");
    const [balance, rules, rev] = await Promise.all([earningsService.balance(astrologerId), earningsService.rules(), consultService.myReviews(astrologerId, {})]);

    return {
      today: { earnedPaise: byDay.get(today) ?? 0, sessions, onlineSec: online[0]?.seconds ?? 0 },
      payout: { openPaise: openPayout?.amountPaise ?? null, openStatus: openPayout?.status ?? null, availablePaise: balance.availablePaise, onHoldPaise: balance.onHoldPaise, minPayoutPaise: rules.minPayoutPaise },
      week,
      appointments: appts.map((a) => ({ id: String(a._id), name: shortName(a.customer?.name), channel: a.channel, startAt: new Date(a.startAt).toISOString(), minutes: a.minutes, status: a.status })),
      reviews: rev.reviews.slice(0, 3).map((r) => ({ id: r.id, name: r.author, stars: r.stars, text: r.text, at: r.at })),
    };
  },

  async performance(astrologerId: string, me: { rating: number; reviewCount: number; totalSessions: number; commissionPct: number; presence: { online: boolean; lastHeartbeatAt?: string | null } }): Promise<PartnerPerformance> {
    const ck = `partner:perf:${astrologerId}`;
    const hit = cache.get<PartnerPerformance>(ck);
    if (hit) return hit;
    const { ConsultSessionModel } = await db();
    const st = (await astroSettingsService.get()).performance;
    const now = Date.now();
    const iso = (ms: number) => new Date(ms).toISOString();
    const d30 = iso(now - 30 * DAY), d7 = iso(now - 7 * DAY), d90 = iso(now - 90 * DAY);

    const [statusCounts, reply, len, repeat, missed7, complaints, online, ratings] = await Promise.all([
      ConsultSessionModel.aggregate<{ _id: string; n: number }>([{ $match: { astrologerId, requestedAt: { $gte: d30 } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
      ConsultSessionModel.find({ astrologerId, channel: "chat", acceptedAt: { $gte: d30 }, firstReplyAt: { $ne: null } }).select("acceptedAt firstReplyAt").limit(2000).lean<{ acceptedAt: string; firstReplyAt: string }[]>(),
      ConsultSessionModel.aggregate<{ n: number; minutes: number }>([
        { $match: { astrologerId, status: "ended", acceptedAt: { $ne: null }, requestedAt: { $gte: d30 } } },
        { $group: { _id: null, n: { $sum: 1 }, minutes: { $sum: { $add: [{ $ifNull: ["$minutesCharged", 0] }, { $ifNull: ["$freeUsed", 0] }] } } } },
      ]),
      ConsultSessionModel.aggregate<{ customers: number; repeat: number }>([
        { $match: { astrologerId, status: "ended", acceptedAt: { $ne: null }, requestedAt: { $gte: d90 } } },
        { $group: { _id: "$customerId", n: { $sum: 1 } } },
        { $group: { _id: null, customers: { $sum: 1 }, repeat: { $sum: { $cond: [{ $gte: ["$n", 2] }, 1, 0] } } } },
      ]),
      ConsultSessionModel.countDocuments({ astrologerId, status: "missed", requestedAt: { $gte: d7 } }),
      ConsultSessionModel.countDocuments({ astrologerId, requestedAt: { $gte: d30 }, reports: { $elemMatch: { by: "customer" } } }),
      onlineDays(astrologerId, 7, me.presence),
      ConsultSessionModel.aggregate<{ n: number; avg: number }>([{ $match: { astrologerId, "rating.status": "approved", "rating.stars": { $gte: 1 } } }, { $group: { _id: null, n: { $sum: 1 }, avg: { $avg: "$rating.stars" } } }]),
    ]);
    const RT = ratings[0] ?? { n: 0, avg: 0 };

    const c = Object.fromEntries(statusCounts.map((x) => [x._id, x.n])) as Record<string, number>;
    const accepted = (c.ended ?? 0) + (c.active ?? 0);
    const asked = accepted + (c.missed ?? 0) + (c.declined ?? 0);
    const replies = reply.map((r) => (Date.parse(r.firstReplyAt) - Date.parse(r.acceptedAt)) / 1000).filter((x) => x >= 0 && x < 3600);
    const L = len[0] ?? { n: 0, minutes: 0 };
    const R = repeat[0] ?? { customers: 0, repeat: 0 };
    const onlineSec = online.reduce((a, d) => a + d.seconds, 0);
    const r1 = (x: number) => Math.round(x * 10) / 10;

    const t = st.targets;
    const kpi = (key: KpiKey, value: number | null, better: Kpi["better"], basis: string): Kpi => ({
      key, value, target: t[key], better, basis,
      onTrack: value === null ? null : better === "higher" ? value >= t[key] : value <= t[key],
    });
    const kpis: Kpi[] = [
      kpi("acceptancePct", asked >= 5 ? Math.round((accepted / asked) * 100) : null, "higher", `${accepted} of ${asked} requests, last 30 days`),
      kpi("replySec", replies.length >= 3 ? Math.round(replies.reduce((a, b) => a + b, 0) / replies.length) : null, "lower", `${replies.length} chats, last 30 days`),
      kpi("rating", RT.n >= 3 ? r1(RT.avg) : null, "higher", `${RT.n} approved reviews`),
      kpi("repeatPct", R.customers >= 5 ? Math.round((R.repeat / R.customers) * 100) : null, "higher", `${R.repeat} of ${R.customers} customers came back, last 90 days`),
      kpi("avgMinutes", L.n >= 3 ? r1(L.minutes / L.n) : null, "higher", `${L.n} sessions, last 30 days`),
      kpi("missed7d", missed7, "lower", "last 7 days"),
      kpi("complaints30d", complaints, "lower", "sessions reported by the customer, last 30 days"),
      kpi("onlineHours7d", r1(onlineSec / 3600), "higher", "last 7 days"),
    ];
    const judged = kpis.filter((k) => k.onTrack !== null);
    const acceptance = kpis[0].value ?? 0;
    const tiers = st.tiers.map((x) => ({ ...x, qualifies: (RT.n ? RT.avg : me.rating) >= x.minRating && me.totalSessions >= x.minSessions && acceptance >= x.minAcceptancePct }));
    const out: PartnerPerformance = {
      kpis,
      score: judged.length ? Math.round((judged.filter((k) => k.onTrack).length / judged.length) * 100) : null,
      online7d: online.map((d) => ({ day: d.day, hours: r1(d.seconds / 3600) })),
      totals: { sessions30d: L.n, minutes30d: Math.round(L.minutes), customers90d: R.customers },
      tiers,
      tier: [...tiers].reverse().find((x) => x.qualifies)?.name ?? null,
      commissionPct: me.commissionPct,
    };
    cache.set(ck, out, 60);
    return out;
  },

  async customers(astrologerId: string): Promise<{ rows: PartnerCustomerRow[]; tags: string[]; stats: { customers: number; repeatPct: number; avgSpendPaise: number; earnedPaise: number } }> {
    const { CustomerNoteModel, ConsultBlockModel } = await db();
    const [agg, notes, blocks, st] = await Promise.all([
      aggregateCustomers(astrologerId),
      CustomerNoteModel.find({ astrologerId }).lean<{ customerId: string; note: string; tags: string[] }[]>(),
      ConsultBlockModel.find({ astrologerId }).select("customerId").lean<{ customerId: string }[]>(),
      astroSettingsService.get(),
    ]);
    const noteBy = new Map(notes.map((n) => [n.customerId, n]));
    const blocked = new Set(blocks.map((b) => b.customerId));
    const rows = agg.map((a) => row(astrologerId, a, noteBy.get(a._id), blocked.has(a._id)));
    const spent = rows.reduce((s, r) => s + r.spentPaise, 0);
    return {
      rows,
      tags: st.performance.customerTags,
      stats: {
        customers: rows.length,
        repeatPct: rows.length ? Math.round((rows.filter((r) => r.sessions > 1).length / rows.length) * 100) : 0,
        avgSpendPaise: rows.length ? Math.round(spent / rows.length) : 0,
        earnedPaise: rows.reduce((s, r) => s + r.earnedPaise, 0),
      },
    };
  },

  async customer(astrologerId: string, key: string): Promise<Result<PartnerCustomerDetail>> {
    const cid = await findCustomerId(astrologerId, key);
    if (!cid) return fail(AppErrors.notFound("Customer not found"));
    const { CustomerNoteModel, ConsultBlockModel, ConsultSessionModel } = await db();
    const [agg, note, block, hist] = await Promise.all([
      aggregateCustomers(astrologerId, cid),
      CustomerNoteModel.findOne({ astrologerId, customerId: cid }).lean<{ note: string; tags: string[] }>(),
      ConsultBlockModel.findOne({ astrologerId, customerId: cid }).select("_id").lean<{ _id: unknown }>(),
      ConsultSessionModel.find({ astrologerId, customerId: cid, status: "ended", acceptedAt: { $ne: null } }).sort({ requestedAt: -1 }).limit(20)
        .select("sessionNumber channel requestedAt minutesCharged freeUsed earningPaise question rating").lean<Doc[]>(),
    ]);
    if (!agg[0]) return fail(AppErrors.notFound("Customer not found"));
    return ok({
      ...row(astrologerId, agg[0], note ?? undefined, Boolean(block)),
      note: note?.note ?? "",
      blockId: block ? String(block._id) : null,
      history: hist.map((s) => ({
        id: String(s._id), number: String(s.sessionNumber ?? ""), channel: String(s.channel ?? "chat"), at: String(s.requestedAt),
        minutes: Number(s.minutesCharged ?? 0) + Number(s.freeUsed ?? 0), earnedPaise: Number(s.earningPaise ?? 0),
        question: String(s.question ?? "").slice(0, 160), stars: (s.rating as { stars?: number } | null)?.stars ?? null,
      })),
    });
  },

  async saveCustomer(astrologerId: string, key: string, input: { note?: string; tags?: string[] }): Promise<Result<{ note: string; tags: string[] }>> {
    const cid = await findCustomerId(astrologerId, key);
    if (!cid) return fail(AppErrors.notFound("Customer not found"));
    const allowed = (await astroSettingsService.get()).performance.customerTags;
    const set: Record<string, unknown> = { updatedAt: new Date().toISOString() };
    if (input.note !== undefined) set.note = input.note.trim().slice(0, 1000);
    if (input.tags !== undefined) set.tags = [...new Set(input.tags)].filter((x) => allowed.includes(x));
    const { CustomerNoteModel } = await db();
    const d = await CustomerNoteModel.findOneAndUpdate({ astrologerId, customerId: cid }, { $set: set }, { upsert: true, returnDocument: "after" }).lean<{ note: string; tags: string[] }>();
    return ok({ note: d?.note ?? "", tags: d?.tags ?? [] });
  },

  /** Block from My customers (same block as from a chat). An open chat with them is not ended here. */
  async blockCustomer(astrologerId: string, key: string, reason: string): Promise<Result<{ ok: true }>> {
    const cid = await findCustomerId(astrologerId, key);
    if (!cid) return fail(AppErrors.notFound("Customer not found"));
    const { ConsultBlockModel, ConsultSessionModel } = await db();
    const last = await ConsultSessionModel.findOne({ astrologerId, customerId: cid }).sort({ requestedAt: -1 }).select("customer").lean<{ customer?: { name?: string } }>();
    await ConsultBlockModel.updateOne(
      { astrologerId, customerId: cid },
      { $set: { reason: (reason.trim() || "Blocked from My customers").slice(0, 300), at: new Date().toISOString(), via: "chat", name: last?.customer?.name ?? "" } },
      { upsert: true },
    );
    cache.del(`live:pc:${astrologerId}`);
    return ok({ ok: true });
  },

  /** For the session side panel: what the astrologer noted about this session's customer. */
  async noteForSession(astrologerId: string, sessionId: string): Promise<Result<{ key: string; name: string; note: string; tags: string[]; sessionsBefore: number }>> {
    if (!/^[a-f0-9]{24}$/i.test(sessionId)) return fail(AppErrors.notFound("Session not found"));
    const { ConsultSessionModel, CustomerNoteModel } = await db();
    const s = await ConsultSessionModel.findOne({ _id: sessionId, astrologerId }).select("customerId customer requestedAt").lean<{ customerId: string; customer?: { name?: string }; requestedAt: string }>();
    if (!s) return fail(AppErrors.notFound("Session not found"));
    const [n, before] = await Promise.all([
      CustomerNoteModel.findOne({ astrologerId, customerId: s.customerId }).lean<{ note: string; tags: string[] }>(),
      ConsultSessionModel.countDocuments({ astrologerId, customerId: s.customerId, status: "ended", acceptedAt: { $ne: null }, requestedAt: { $lt: s.requestedAt } }),
    ]);
    return ok({ key: customerKey(astrologerId, s.customerId), name: shortName(s.customer?.name), note: n?.note ?? "", tags: n?.tags ?? [], sessionsBefore: before });
  },
};

function row(astrologerId: string, a: Agg, note: { note: string; tags: string[] } | undefined, blocked: boolean): PartnerCustomerRow {
  return {
    key: customerKey(astrologerId, a._id), name: shortName(a.name), city: cityOf(a.place),
    sessions: a.sessions, minutes: Math.round(a.minutes), spentPaise: Math.max(0, a.charged - a.refunded), earnedPaise: a.earned,
    firstAt: a.firstAt, lastAt: a.lastAt, lastRating: typeof a.stars === "number" ? a.stars : null, channels: a.channels ?? [],
    tags: note?.tags ?? [], hasNote: Boolean(note?.note), blocked,
  };
}
