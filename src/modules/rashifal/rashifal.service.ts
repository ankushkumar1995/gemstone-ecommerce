import "server-only";
/**
 * Daily rashifal service.
 *
 *   customer   today's personal rashifal (from the primary birth profile),
 *              the morning push time / on-off, the language last used
 *   public     today's rashifal for a Moon sign (Horoscope screen)
 *   job        every sweep from 03:00 IST: for each customer with an active
 *              phone, write today's words and queue the "Aaj ka din" push for
 *              their chosen time (resumable cursor, one server at a time)
 *   admin      settings, today's numbers, preview for one customer
 *
 * Words: shared AI text per day facts (rashifal_texts), written once with a
 * lock; while it is being written, after a failure, or over the daily cap the
 * written rules are used. A customer never waits more than ~7 s: after that
 * the rules are shown and the AI finishes in the background for next time.
 */
import { after } from "next/server";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { geminiConfigured } from "@/core/ai/gemini";
import { natalChart, vimshottari } from "@/modules/ask/ask.chart";
import { rashifalSettingsService, type RashifalSettings } from "./rashifal.settings";
import { addDays, dayCore, gocharFor, istAt, istDate, istNoon, textKey, weekScores, type Gochar, type NatalFacts } from "./rashifal.engine";
import { AREA_LABEL, factorsOf, luckyOf, nakName, pushTitle, rulesText, signName } from "./rashifal.text";
import { writeDay } from "./rashifal.ai";
import { AREAS, type DayCore, type DayText, type RLang, type RashifalView, type SignRashifalView } from "./rashifal.types";

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./rashifal.model");
}

const DAY_MS = 86_400_000;
/** The morning job starts at this IST time (the earliest push time should be after it). */
const PREPARE_FROM = "03:00";
/** A push more than this late is not sent that day. */
const LATE_MS = 3 * 3_600_000;
const nowIso = () => new Date().toISOString();
const isId = (s: string) => /^[a-f0-9]{24}$/i.test(s);

const LANG_OF: Record<string, RLang> = { English: "en", Hindi: "hi", Hinglish: "hinglish" };
export function toLang(v?: string | null): RLang | null {
  if (v === "en" || v === "hi" || v === "hinglish") return v;
  return v ? LANG_OF[v] ?? null : null;
}

type Profile = { customerId: string; dob: string; birthTime: string; timeAccuracy: string; birthPlace: string; language?: string };

interface Natal extends NatalFacts {
  timeKnown: boolean;
  uncertain: boolean;
  lagna: number | null;
  dasha: { md: string; ad: string; mdEnd: string; adEnd: string } | null;
}

/** Birth facts for the day. The nakshatra and dasha are left out when the birth time is not known (the Moon moves a nakshatra a day). */
function natalOf(p: Profile, date: string): Natal | null {
  const c = natalChart(p);
  if (!c) return null;
  const moon = c.k.planets.find((x) => x.planet === "Moon");
  if (!moon) return null;
  const slack = p.timeAccuracy === "exact" ? 0 : p.timeAccuracy === "approximate" ? 1.1 : 6.5;
  const uncertain = moon.degreeInSign < slack || 30 - moon.degreeInSign < slack;
  const v = c.timeKnown ? vimshottari(moon.longitude, c.utc, istNoon(date)) : null;
  return {
    sign: c.k.moonSign.rashiIndex, nak: c.timeKnown ? c.k.nakshatra.index : null, md: v?.md ?? null, ad: v?.ad ?? null,
    timeKnown: c.timeKnown, uncertain, lagna: c.timeKnown && c.placeKnown ? c.k.ascendant.rashiIndex : null,
    dasha: v ? { md: v.md, ad: v.ad, mdEnd: new Date(v.mdEnd).toISOString(), adEnd: new Date(v.adEnd).toISOString() } : null,
  };
}

async function profileOf(customerId: string): Promise<Profile | null> {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const { AstroProfileModel } = await import("@/modules/astro-profiles/astro-profile.model");
  const p = await AstroProfileModel.findOne({ customerId, isPrimary: true }).lean<Profile>();
  return p?.dob ? p : null;
}

/* ---------------- the words ---------------- */

/** Take one AI writing from today's cap (atomic). */
async function reserveAi(date: string, cap: number): Promise<boolean> {
  const { RashifalRunModel } = await M();
  try {
    const r = await RashifalRunModel.findOneAndUpdate(cap > 0 ? { date, aiCalls: { $lt: cap } } : { date }, { $inc: { aiCalls: 1 } }, { upsert: true, returnDocument: "after" }).lean();
    return !!r;
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false; // today's row exists and is full
    throw e;
  }
}

type Words = { text: DayText; source: "ai" | "rules" };

async function wordsFor(c: DayCore, lang: RLang, s: RashifalSettings): Promise<Words> {
  const rules = (): Words => ({ text: rulesText(c, lang), source: "rules" });
  if (s.mode !== "ai" || !geminiConfigured()) return rules();
  const { RashifalTextModel } = await M();
  const key = textKey(c, lang);
  const hit = await RashifalTextModel.findOne({ key }).lean();
  if (hit?.source === "ai" && hit.text) return { text: hit.text, source: "ai" };
  const now = nowIso();
  if ((hit?.retryAfter && hit.retryAfter > now) || (hit?.lockUntil && hit.lockUntil > now)) return rules();
  if (!hit) {
    await RashifalTextModel.updateOne({ key }, {
      $setOnInsert: { key, date: c.date, lang, source: "rules", text: null, lockUntil: null, retryAfter: null, lastError: null, ms: null, expiresAt: new Date(Date.parse(`${c.date}T00:00:00Z`) + 8 * DAY_MS) },
    }, { upsert: true }).catch(() => undefined);
  }
  const locked = await RashifalTextModel.findOneAndUpdate(
    { key, source: { $ne: "ai" }, lockUntil: { $not: { $gt: now } }, retryAfter: { $not: { $gt: now } } },
    { $set: { lockUntil: new Date(Date.now() + 50_000).toISOString() } },
    { returnDocument: "after" },
  ).lean();
  if (!locked) return rules();
  const release = (set: Record<string, unknown>) => RashifalTextModel.updateOne({ key }, { $set: { lockUntil: null, ...set } }).catch(() => undefined);
  if (!(await reserveAi(c.date, s.dailyAiCap))) {
    await release({ retryAfter: new Date(Date.now() + 30 * 60_000).toISOString(), lastError: "daily cap reached" });
    return rules();
  }
  const { askSettingsService } = await import("@/modules/ask");
  const ask = await askSettingsService.get();
  const r = await writeDay(c, lang, { model: s.model, fallbackModel: s.fallbackModel, extra: s.extraInstructions, blockedWords: ask.blockedWords });
  if (r.ok) {
    await release({ source: "ai", text: r.text, retryAfter: null, lastError: null, ms: r.ms });
    return { text: r.text, source: "ai" };
  }
  await release({ retryAfter: new Date(Date.now() + (r.retryable ? 20 : 120) * 60_000).toISOString(), lastError: r.why });
  return rules();
}

/** For a person waiting on the screen: the AI's words if ready within ~7 s, else the rules now and the AI keeps going for next time. */
async function wordsNow(c: DayCore, lang: RLang, s: RashifalSettings): Promise<Words> {
  const job = wordsFor(c, lang, s).catch((): Words => ({ text: rulesText(c, lang), source: "rules" }));
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<null>((res) => { timer = setTimeout(() => res(null), 7_000); });
  const first = await Promise.race([job, late]);
  clearTimeout(timer);
  if (first) return first;
  try { after(() => job); } catch { void job; }
  return { text: rulesText(c, lang), source: "rules" };
}

/* ---------------- preferences ---------------- */

const timeOf = (pref: string | null | undefined, s: RashifalSettings) => (pref && s.times.includes(pref) ? pref : s.defaultTime);

async function alertOf(customerId: string, s: RashifalSettings, prefTime: string | null): Promise<RashifalView["alert"]> {
  const { pushService } = await import("@/modules/push");
  const p = await pushService.prefs(customerId).catch(() => null);
  return { on: s.pushEnabled && (p?.groups.daily ?? true), time: timeOf(prefTime, s), times: s.times };
}

/* ---------------- views ---------------- */

function areasOf(c: DayCore, t: DayText, l: RLang) {
  return AREAS.map((k) => ({ key: k, label: AREA_LABEL[k][l], score: c.areas[k], text: t.areas[k] }));
}

const NEED_PROFILE = () => fail(AppErrors.validation("Add your birth details to see your daily rashifal.", { reason: "NEED_PROFILE" }));
const DISABLED = () => fail(AppErrors.notFound("Daily rashifal is not available right now.", { reason: "DISABLED" }));

async function personalView(p: Profile, lang: RLang, s: RashifalSettings, prefTime: string | null): Promise<Result<RashifalView>> {
  const date = istDate();
  const n = natalOf(p, date);
  if (!n) return NEED_PROFILE();
  const g = gocharFor(n.sign, date);
  const c = dayCore(n, date, g);
  const [w, alert] = await Promise.all([wordsNow(c, lang, s), alertOf(p.customerId, s, prefTime)]);
  return ok({
    date, lang, source: w.source, score: c.score, headline: w.text.headline, summary: w.text.summary,
    areas: areasOf(c, w.text, lang), do: w.text.do, avoid: w.text.avoid, remedy: w.text.remedy, lucky: luckyOf(c, lang),
    natal: { sign: n.sign, signName: signName(n.sign, lang), nakshatra: n.nak === null ? "" : nakName(n.nak, lang), uncertain: n.uncertain, lagna: n.lagna === null ? null : signName(n.lagna, lang), timeKnown: n.timeKnown },
    dasha: n.dasha,
    today: { sign: c.transitSign, signName: signName(c.transitSign, lang), nakshatra: nakName(c.transitNak, lang), house: c.house, chandrashtama: c.chandrashtama },
    factors: factorsOf(c, lang, n.dasha), week: weekScores(n, date, g),
    disclaimer: s.texts[lang].disclaimer, alert,
  });
}

export const rashifalService = {
  /** Today's personal rashifal. `langParam` is the app language; it is remembered for the morning push. */
  async forCustomer(customerId: string, langParam?: string | null): Promise<Result<RashifalView>> {
    const s = await rashifalSettingsService.get();
    if (!s.enabled) return DISABLED();
    const p = await profileOf(customerId);
    if (!p) return NEED_PROFILE();
    const { RashifalPrefModel, RashifalDayModel } = await M();
    const pref = await RashifalPrefModel.findOne({ customerId }).lean();
    const asked = toLang(langParam);
    const lang = asked ?? pref?.lang ?? toLang(p.language) ?? "en";
    if (asked && asked !== pref?.lang) await RashifalPrefModel.updateOne({ customerId }, { $set: { lang: asked, updatedAt: nowIso() }, $setOnInsert: { time: null } }, { upsert: true }).catch(() => undefined);
    const r = await personalView(p, lang, s, pref?.time ?? null);
    if (r.ok) {
      const at = nowIso();
      await RashifalDayModel.updateOne({ customerId, date: r.value.date }, { $inc: { views: 1 }, $set: { lastAt: at, score: r.value.score }, $setOnInsert: { firstAt: at, expiresAt: new Date(Date.now() + 60 * DAY_MS) } }, { upsert: true }).catch(() => undefined);
    }
    return r;
  },

  /** Today's rashifal for a Moon sign (no personal facts). */
  async forSign(sign: number, langParam?: string | null): Promise<Result<SignRashifalView>> {
    const s = await rashifalSettingsService.get();
    if (!s.enabled) return DISABLED();
    if (!Number.isInteger(sign) || sign < 0 || sign > 11) return fail(AppErrors.validation("Pick a sign"));
    const lang = toLang(langParam) ?? "en";
    const date = istDate();
    const c = dayCore({ sign, nak: null, md: null, ad: null }, date);
    const w = await wordsNow(c, lang, s);
    return ok({
      date, lang, source: w.source, sign, signName: signName(sign, lang), score: c.score, headline: w.text.headline, summary: w.text.summary,
      areas: areasOf(c, w.text, lang), do: w.text.do, avoid: w.text.avoid, remedy: w.text.remedy, lucky: luckyOf(c, lang), disclaimer: s.texts[lang].disclaimer,
    });
  },

  async prefs(customerId: string): Promise<RashifalView["alert"] & { enabled: boolean }> {
    const s = await rashifalSettingsService.get();
    const { RashifalPrefModel } = await M();
    const pref = await RashifalPrefModel.findOne({ customerId }).lean();
    return { ...(await alertOf(customerId, s, pref?.time ?? null)), enabled: s.enabled && s.pushEnabled };
  },

  /** Change the morning push time and / or turn it on or off. A push already waiting for today moves to the new time if that is still ahead. */
  async setPrefs(customerId: string, input: { time?: string; on?: boolean }): Promise<Result<RashifalView["alert"] & { enabled: boolean }>> {
    const s = await rashifalSettingsService.get();
    if (input.time !== undefined && !s.times.includes(input.time)) return fail(AppErrors.validation("Pick one of the times shown"));
    const { RashifalPrefModel } = await M();
    if (input.time !== undefined) {
      await RashifalPrefModel.updateOne({ customerId }, { $set: { time: input.time, updatedAt: nowIso() }, $setOnInsert: { lang: null } }, { upsert: true });
      const date = istDate();
      const at = istAt(date, input.time);
      if (at > Date.now()) {
        const { PushOutboxModel } = await import("@/modules/push/push.model");
        await PushOutboxModel.updateOne({ key: `daily:${date}:${customerId}`, status: "queued" }, { $set: { sendAfter: new Date(at).toISOString() } }).catch(() => undefined);
      }
    }
    if (input.on !== undefined) {
      const { pushService } = await import("@/modules/push");
      const r = await pushService.setPrefs(customerId, { groups: { daily: input.on } });
      if (!r.ok) return r;
    }
    return ok(await this.prefs(customerId));
  },

  /**
   * The morning job (called by the sweep every few minutes). From 03:00 IST it
   * walks the customers with an active phone in id order, from where it
   * stopped, ~15 s per call: writes today's words and queues the push for the
   * customer's time (key `daily:<date>:<customerId>`, so never twice). Skips
   * people without birth details, with the alert off, or whose time passed
   * more than 3 hours ago (signed up later in the day).
   */
  async sweep(): Promise<Record<string, unknown> | null> {
    if (Date.now() - lastSweep < 60_000) return null;
    lastSweep = Date.now();
    const s = await rashifalSettingsService.get();
    if (!s.enabled || !s.pushEnabled) return { off: true };
    const { astroSettingsService } = await import("@/modules/astro-settings");
    const st = await astroSettingsService.get();
    if (!st.push.enabled || !st.push.groups.daily) return { off: true };
    const date = istDate();
    if (Date.now() < istAt(date, PREPARE_FROM)) return null;

    const { RashifalRunModel, RashifalPrefModel } = await M();
    await RashifalRunModel.updateOne({ date }, { $setOnInsert: { date } }, { upsert: true }).catch(() => undefined);
    const run = await RashifalRunModel.findOneAndUpdate(
      { date, done: false, leaseUntil: { $not: { $gt: nowIso() } } },
      { $set: { leaseUntil: new Date(Date.now() + 90_000).toISOString() } },
      { returnDocument: "after" },
    ).lean();
    if (!run) return null; // finished today, or another server is on it
    if (!run.startedAt) await RashifalRunModel.updateOne({ date, startedAt: null }, { $set: { startedAt: nowIso() } });

    const { PushDeviceModel, PushPrefModel } = await import("@/modules/push/push.model");
    const { AstroProfileModel } = await import("@/modules/astro-profiles/astro-profile.model");
    const { pushService } = await import("@/modules/push");
    const deadline = Date.now() + 15_000;
    const dayEnd = istAt(addDays(date, 1), "00:00");
    const gochar = new Map<number, Gochar>();
    let last = run.last;
    let done = false;
    const n = { people: 0, queued: 0, skipped: 0, late: 0 };

    outer: while (Date.now() < deadline) {
      const ids = (await PushDeviceModel.aggregate<{ _id: string }>([
        { $match: { active: true, ...(last ? { customerId: { $gt: last } } : {}) } },
        { $group: { _id: "$customerId" } }, { $sort: { _id: 1 } }, { $limit: 100 },
      ])).map((x) => x._id).filter(Boolean);
      if (!ids.length) { done = true; break; }
      const [profiles, pushPrefs, prefs] = await Promise.all([
        AstroProfileModel.find({ customerId: { $in: ids }, isPrimary: true }).select("customerId dob birthTime timeAccuracy birthPlace language").lean<Profile[]>(),
        PushPrefModel.find({ customerId: { $in: ids } }).select("customerId groups").lean<{ customerId: string; groups?: Record<string, boolean> }[]>(),
        RashifalPrefModel.find({ customerId: { $in: ids } }).lean(),
      ]);
      const prof = new Map(profiles.map((p) => [p.customerId, p]));
      const off = new Set(pushPrefs.filter((p) => p.groups?.daily === false).map((p) => p.customerId));
      const pref = new Map(prefs.map((p) => [p.customerId, p]));
      for (const cid of ids) {
        if (Date.now() >= deadline) break outer;
        last = cid;
        const p = prof.get(cid);
        const natal = p?.dob ? natalOf(p, date) : null;
        if (!p || !natal || off.has(cid)) { n.skipped++; continue; }
        const rp = pref.get(cid);
        const sendAt = istAt(date, timeOf(rp?.time, s));
        if (Date.now() > sendAt + LATE_MS) { n.late++; continue; }
        const lang = rp?.lang ?? toLang(p.language) ?? "en";
        if (!gochar.has(natal.sign)) gochar.set(natal.sign, gocharFor(natal.sign, date));
        const c = dayCore(natal, date, gochar.get(natal.sign));
        const w = await wordsFor(c, lang, s).catch((): Words => ({ text: rulesText(c, lang), source: "rules" }));
        n.people++;
        n.queued += await pushService.queue({
          customerId: cid, key: `daily:${date}:${cid}`, group: "daily", kind: "daily_rashifal",
          title: pushTitle(s.texts[lang].pushTitle, c, lang), body: w.text.headline, url: "/my-day",
          sendAfter: new Date(sendAt).toISOString(), ttlSec: Math.max(600, Math.round((dayEnd - Math.max(Date.now(), sendAt)) / 1000)),
          tag: "daily", inbox: false, data: { date },
        }).catch(() => 0);
      }
      if (ids.length < 100) { done = true; break; }
    }
    await RashifalRunModel.updateOne({ date }, { $set: { last, done, leaseUntil: null, ...(done ? { finishedAt: nowIso() } : {}) }, $inc: n });
    return { date, done, ...n };
  },

  /* ---------------- admin ---------------- */

  async adminStats() {
    const s = await rashifalSettingsService.get();
    const date = istDate();
    const { RashifalRunModel, RashifalTextModel, RashifalDayModel } = await M();
    const { PushOutboxModel } = await import("@/modules/push/push.model");
    const from = addDays(date, -6);
    const [run, texts, views, push, push7] = await Promise.all([
      RashifalRunModel.findOne({ date }).lean(),
      RashifalTextModel.aggregate<{ _id: string; n: number; ms: number }>([{ $match: { date } }, { $group: { _id: "$source", n: { $sum: 1 }, ms: { $avg: "$ms" } } }]),
      RashifalDayModel.aggregate<{ _id: string; people: number; views: number }>([{ $match: { date: { $gte: from } } }, { $group: { _id: "$date", people: { $sum: 1 }, views: { $sum: "$views" } } }]),
      PushOutboxModel.aggregate<{ _id: string; n: number; opened: number }>([{ $match: { key: { $regex: `^daily:${date}:` } } }, { $group: { _id: "$status", n: { $sum: 1 }, opened: { $sum: { $cond: [{ $ifNull: ["$readAt", false] }, 1, 0] } } } }]),
      PushOutboxModel.aggregate<{ _id: string; sent: number; opened: number }>([
        { $match: { key: { $regex: "^daily:" }, createdOn: { $gte: new Date(Date.now() - 8 * DAY_MS) } } },
        { $group: { _id: { $substrBytes: ["$key", 6, 10] }, sent: { $sum: { $cond: [{ $eq: ["$status", "sent"] }, 1, 0] } }, opened: { $sum: { $cond: [{ $ifNull: ["$readAt", false] }, 1, 0] } } } },
      ]),
    ]);
    const byStatus = Object.fromEntries(push.map((x) => [x._id, x.n]));
    const ai = texts.find((t) => t._id === "ai");
    return {
      date, aiConfigured: geminiConfigured(), mode: s.mode, enabled: s.enabled, pushEnabled: s.pushEnabled,
      run: run ? { done: run.done, people: run.people, queued: run.queued, skipped: run.skipped, late: run.late, startedAt: run.startedAt, finishedAt: run.finishedAt } : null,
      ai: { calls: run?.aiCalls ?? 0, cap: s.dailyAiCap, written: ai?.n ?? 0, avgMs: Math.round(ai?.ms ?? 0), failedOrWaiting: texts.find((t) => t._id === "rules")?.n ?? 0, estCostPaise: (run?.aiCalls ?? 0) * s.costPerAiPaise },
      push: { queued: byStatus.queued ?? 0, sent: byStatus.sent ?? 0, skipped: byStatus.skipped ?? 0, failed: (byStatus.failed ?? 0) + (byStatus.expired ?? 0), opened: push.reduce((a, x) => a + x.opened, 0) },
      viewersToday: views.find((v) => v._id === date)?.people ?? 0,
      days: Array.from({ length: 7 }, (_, i) => {
        const d = addDays(from, i);
        const v = views.find((x) => x._id === d);
        const p = push7.find((x) => x._id === d);
        return { date: d, viewers: v?.people ?? 0, views: v?.views ?? 0, pushSent: p?.sent ?? 0, pushOpened: p?.opened ?? 0 };
      }),
    };
  },

  /** Admin: what one customer sees today (by id or phone), in a language. */
  async adminPreview(input: { customerId?: string; phone?: string; lang?: string }): Promise<Result<RashifalView & { facts: string }>> {
    let customerId = input.customerId?.trim() ?? "";
    if (!customerId && input.phone) {
      const { CustomerModel } = await import("@/modules/customers/customer.model");
      const digits = input.phone.replace(/\D/g, "").slice(-10);
      if (digits.length === 10) {
        const c = await CustomerModel.findOne({ phone: { $regex: `${digits}$` } }).select("_id").lean<{ _id: unknown }>();
        customerId = c ? String(c._id) : "";
      }
    }
    if (!isId(customerId)) return fail(AppErrors.notFound("Customer not found"));
    const p = await profileOf(customerId);
    if (!p) return fail(AppErrors.validation("This customer has no birth details saved."));
    const s = await rashifalSettingsService.get();
    const { RashifalPrefModel } = await M();
    const pref = await RashifalPrefModel.findOne({ customerId }).lean();
    const lang = toLang(input.lang) ?? pref?.lang ?? toLang(p.language) ?? "en";
    const r = await personalView(p, lang, s, pref?.time ?? null);
    if (!r.ok) return r;
    const { factsText } = await import("./rashifal.ai");
    const n = natalOf(p, r.value.date);
    return ok({ ...r.value, facts: n ? factsText(dayCore(n, r.value.date)) : "" });
  },
};

export type RashifalAdminStats = Awaited<ReturnType<(typeof rashifalService)["adminStats"]>>;

let lastSweep = 0;
