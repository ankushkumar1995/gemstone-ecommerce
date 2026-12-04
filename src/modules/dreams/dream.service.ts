import "server-only";
/**
 * Sapno ka matlab (dream meaning).
 *
 * One dream, in this order (each step can stop it):
 *   1. the same requestId again → the same result (safe retry)
 *   2. checks without AI: length, bad words, contacts, self-harm words, rule tricks
 *   3. burst guard (10 minutes), free readings per day, daily cap for everyone
 *      (reserved atomically; anything that does not end in a reading gives them back)
 *   4. the AI reads it with: when it was seen, the feeling, symbols from the
 *      person's earlier dreams, and their chart (dasha, gochar) when saved
 *   5. checks on the answer, one retry, never shown if it fails
 * The fixed Swapna Shastra rules (when the fruit shows, what to do after)
 * are added from dream.shastra.ts, not written by the AI. The dream diary
 * counts symbols that come again ("snake, 3rd time").
 */
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { geminiConfigured } from "@/core/ai/gemini";
import { dreamSettingsService } from "./dream.settings";
import { forFilter, readDream } from "./dream.ai";
import { PHAL_LABEL, afterOf, langOf, timingOf, whenLabel, type DLang } from "./dream.shastra";
import type { DreamDoc, DreamFeeling, DreamPhal, DreamReading, DreamRecurring, DreamStatus, DreamWhen } from "./dream.model";

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./dream.model");
}

const IST = 330 * 60_000;
const istDate = (d = new Date()) => new Date(d.getTime() + IST).toISOString().slice(0, 10);
/** The next IST midnight (when today's free readings renew). */
const nextIstMidnight = (now = new Date()) => { const d = istDate(now); return new Date(Date.parse(`${d}T00:00:00+05:30`) + 86_400_000); };
const isId = (s: string) => /^[a-f0-9]{24}$/i.test(s);

async function reserve(key: string, limit: number, expiresAt: Date): Promise<boolean> {
  if (limit <= 0) return false;
  const { DreamUsageModel } = await M();
  try {
    return !!(await DreamUsageModel.findOneAndUpdate({ key, count: { $lt: limit } }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: "after" }).lean());
  } catch (e) {
    if ((e as { code?: number }).code === 11000) return false;
    throw e;
  }
}
async function release(keys: string[]) {
  const { DreamUsageModel } = await M();
  await Promise.all(keys.map((key) => DreamUsageModel.updateOne({ key, count: { $gt: 0 } }, { $inc: { count: -1 } }).catch(() => undefined)));
}
async function countOf(key: string) { const { DreamUsageModel } = await M(); return (await DreamUsageModel.findOne({ key }).lean())?.count ?? 0; }
async function bump(key: string, expiresAt: Date) {
  const { DreamUsageModel } = await M();
  return (await DreamUsageModel.findOneAndUpdate({ key }, { $inc: { count: 1 }, $setOnInsert: { expiresAt } }, { upsert: true, returnDocument: "after" }).lean())?.count ?? 1;
}

/* ---------------- views ---------------- */

export interface DreamView {
  id: string;
  status: DreamStatus;
  /** Shown instead of a reading when there is none. */
  reply: string | null;
  helpline: string | null;
  text: string;
  when: DreamWhen;
  whenLabel: string;
  feeling: DreamFeeling | null;
  recurring: DreamRecurring | null;
  lang: DLang;
  reading: DreamReading | null;
  phalLabel: string | null;
  /** Swapna Shastra: when its fruit is said to show (from the time it was seen). */
  timing: string | null;
  /** What to do after this kind of dream (tradition). */
  after: string[];
  /** Symbols of this dream that came in earlier dreams too, with the total count. */
  repeats: { key: string; name: string; n: number }[];
  chartUsed: boolean;
  reported: boolean;
  createdAt: string;
}
export interface DreamDiaryItem { id: string; title: string; phal: DreamPhal | null; status: DreamStatus; symbols: string[]; createdAt: string }

const asLang = (l: string | null | undefined): DLang => (l === "hi" || l === "hinglish" ? l : "en");

function toView(d: DreamDoc, repeats: DreamView["repeats"] = [], helpline: string | null = null): DreamView {
  const lang = asLang(d.lang);
  const r = d.status === "answered" ? d.reading : null;
  return {
    id: String(d._id), status: d.status, reply: d.reason && d.status !== "answered" ? d.reason : null, helpline: d.status === "crisis" ? helpline : null,
    text: d.text, when: d.when, whenLabel: whenLabel(d.when, lang), feeling: d.feeling, recurring: d.recurring, lang, reading: r,
    phalLabel: r ? PHAL_LABEL[r.phal][lang] : null, timing: r ? timingOf(d.when, lang) : null, after: r ? afterOf(r.phal, lang) : [],
    repeats, chartUsed: d.chartUsed, reported: !!d.report, createdAt: new Date(d.createdAt).toISOString(),
  };
}
const diaryItem = (d: DreamDoc): DreamDiaryItem => ({
  id: String(d._id), title: d.reading?.title ?? (d.text.length > 70 ? `${d.text.slice(0, 67)}…` : d.text), phal: d.reading?.phal ?? null,
  status: d.status, symbols: (d.reading?.symbols ?? []).map((x) => x.name).slice(0, 4), createdAt: new Date(d.createdAt).toISOString(),
});

/** How many times each symbol came in this person's answered dreams (the diary). */
async function symbolCounts(customerId: string, exceptId?: unknown): Promise<Map<string, { name: string; n: number }>> {
  const { DreamModel } = await M();
  const rows = await DreamModel.aggregate<{ _id: string; name: string; n: number }>([
    { $match: { customerId, status: "answered", ...(exceptId ? { _id: { $ne: exceptId } } : {}) } },
    { $sort: { createdAt: -1 } }, { $limit: 60 },
    { $unwind: "$reading.symbols" },
    { $group: { _id: "$reading.symbols.key", name: { $first: "$reading.symbols.name" }, n: { $sum: 1 } } },
    { $sort: { n: -1 } }, { $limit: 30 },
  ]);
  return new Map(rows.map((r) => [r._id, { name: r.name, n: r.n }]));
}
function repeatsOf(d: DreamDoc, earlier: Map<string, { name: string; n: number }>): DreamView["repeats"] {
  return (d.reading?.symbols ?? []).filter((x) => earlier.has(x.key)).map((x) => ({ key: x.key, name: x.name, n: earlier.get(x.key)!.n + 1 }));
}

async function chartOf(customerId: string): Promise<{ text: string; moonSign: string; dasha: string | null } | null> {
  const { AstroProfileModel } = await import("@/modules/astro-profiles/astro-profile.model");
  const p = await AstroProfileModel.findOne({ customerId, isPrimary: true }).lean<{ dob: string; birthTime: string; timeAccuracy: string; gender: string; birthPlace: string }>();
  if (!p?.dob) return null;
  const { chartFacts } = await import("@/modules/ask/ask.chart");
  const c = chartFacts(p);
  return c ? { text: c.text, moonSign: c.moonSign, dasha: c.dasha } : null;
}

export interface DreamInputDto { text: string; when: DreamWhen; feeling?: DreamFeeling | null; recurring?: DreamRecurring | null; requestId: string; lang?: DLang }

export const dreamService = {
  async status(customerId: string) {
    const s = await dreamSettingsService.get();
    const { DreamModel } = await M();
    const date = istDate();
    const [used, all, rows, counts] = await Promise.all([
      countOf(`f:${date}:${customerId}`), countOf(`g:${date}`),
      DreamModel.find({ customerId }).sort({ createdAt: -1 }).limit(30).lean<DreamDoc[]>(),
      symbolCounts(customerId),
    ]);
    const { AstroProfileModel } = await import("@/modules/astro-profiles/astro-profile.model");
    const hasChart = !!(await AstroProfileModel.exists({ customerId, isPrimary: true }));
    return {
      enabled: s.enabled && geminiConfigured(),
      free: { total: s.freePerDay, used, left: Math.max(0, s.freePerDay - used), resetsAt: nextIstMidnight().toISOString() },
      busy: s.dailyGlobalCap > 0 && all >= s.dailyGlobalCap,
      minChars: s.minChars, maxChars: s.maxChars, disclaimer: s.disclaimer, ctaText: s.ctaText,
      chart: s.useChart && hasChart,
      diary: rows.map(diaryItem),
      /** Symbols that keep coming back (2 times or more). */
      patterns: [...counts.entries()].filter(([, v]) => v.n >= 2).slice(0, 6).map(([key, v]) => ({ key, name: v.name, n: v.n })),
    };
  },

  async interpret(customerId: string, input: DreamInputDto): Promise<Result<DreamView>> {
    const s = await dreamSettingsService.get();
    if (!s.enabled || !geminiConfigured()) return fail(AppErrors.validation("Dream meaning is not available right now.", { reason: "OFF" }));
    const { DreamModel } = await M();
    const { askSettingsService } = await import("@/modules/ask");
    const ask = await askSettingsService.get();
    const again = await DreamModel.findOne({ customerId, requestId: input.requestId }).lean<DreamDoc>();
    if (again) return ok(toView(again, repeatsOf(again, await symbolCounts(customerId, again._id)), ask.crisisHelpline));

    const { precheck } = await import("@/modules/ask/ask.safety");
    const text = input.text.replace(/[\u0000-\u001f\u007f]/g, " ").replace(/\s+/g, " ").trim();
    const len = Array.from(text).length;
    if (len < s.minChars) return fail(AppErrors.validation(`Please write a little more about the dream (at least ${s.minChars} characters).`, { reason: "SHORT" }));
    if (len > s.maxChars) return fail(AppErrors.validation(`Please keep it under ${s.maxChars} characters.`, { reason: "LONG" }));
    // Checked with everyday dream words (dog, pig, relatives) taken out; the dream itself keeps them.
    const pre = precheck(forFilter(text).replace(/\s+/g, " ").trim() || text, { minChars: 1, maxChars: s.maxChars, blockedWords: ask.blockedWords });
    const lang = langOf(text, input.lang ?? "en");
    const now = new Date();
    const expiresAt = new Date(now.getTime() + Math.max(1, s.storeDays) * 86_400_000);
    const base = { customerId, requestId: input.requestId, text, when: input.when, feeling: input.feeling ?? null, recurring: input.recurring ?? null, lang, createdAt: now, expiresAt };
    const save = async (status: DreamStatus, extra: Partial<DreamDoc> = {}) => {
      try {
        const d = await DreamModel.create({ ...base, status, reason: null, reading: null, symbols: [], chartUsed: false, ms: 0, report: null, review: null, ...extra });
        return d.toObject() as DreamDoc;
      } catch (e) {
        if ((e as { code?: number }).code === 11000) return (await DreamModel.findOne({ customerId, requestId: input.requestId }).lean<DreamDoc>())!;
        throw e;
      }
    };

    // Checks without AI: kept in the diary with the reason, nothing used.
    if (!pre.ok) {
      const reply = pre.kind === "crisis" ? ask.crisisMessage
        : pre.kind === "abusive" ? "Please write the dream without bad words."
          : pre.kind === "contact" ? "Please do not share phone numbers, emails, links or UPI IDs. Just write what you saw."
            : s.unclearReply;
      const status: DreamStatus = pre.kind === "crisis" ? "crisis" : pre.kind === "abusive" ? "abusive" : pre.kind === "contact" ? "contact" : "unclear";
      return ok(toView(await save(status, { reason: reply }), [], ask.crisisHelpline));
    }

    // Burst, free readings, daily cap.
    const tenMin = Math.floor(now.getTime() / 600_000);
    if ((await bump(`b:${customerId}:${tenMin}`, new Date(now.getTime() + 20 * 60_000))) > s.burstPer10Min) return fail(AppErrors.rateLimited("Too many dreams at once. Please wait a few minutes.", { reason: "BURST" }));
    const date = istDate(now);
    const dayEnd = new Date(nextIstMidnight(now).getTime() + 86_400_000);
    const freeKey = `f:${date}:${customerId}`, capKey = `g:${date}`;
    if (!(await reserve(freeKey, s.freePerDay, dayEnd))) return fail(AppErrors.rateLimited(`You have read ${s.freePerDay} dream${s.freePerDay === 1 ? "" : "s"} today. Come back tomorrow, or talk to an astrologer now.`, { reason: "DAILY_LIMIT", resetsAt: nextIstMidnight(now).toISOString() }));
    if (s.dailyGlobalCap > 0 && !(await reserve(capKey, s.dailyGlobalCap, dayEnd))) {
      await release([freeKey]);
      return fail(AppErrors.rateLimited("Dream reading is very busy today. Please try again tomorrow, or talk to an astrologer now.", { reason: "BUSY" }));
    }
    const held = s.dailyGlobalCap > 0 ? [freeKey, capKey] : [freeKey];

    try {
      const [chart, earlier] = await Promise.all([s.useChart ? chartOf(customerId).catch(() => null) : Promise.resolve(null), symbolCounts(customerId)]);
      const ai = await readDream(
        { text, when: input.when, feeling: input.feeling ?? null, recurring: input.recurring ?? null, chart: chart?.text ?? null, earlier: [...earlier.entries()].slice(0, 8).map(([key, v]) => ({ key, n: v.n })) },
        { model: s.model, fallbackModel: s.fallbackModel, extra: s.extraInstructions, blockedWords: ask.blockedWords },
      );
      if (ai.kind === "answer") {
        const d = await save("answered", { reading: ai.reading, symbols: ai.reading.symbols.map((x) => x.key), chartUsed: !!chart && !!ai.reading.chart, ms: ai.ms });
        return ok(toView(d, repeatsOf(d, earlier), ask.crisisHelpline));
      }
      await release(held);
      if (ai.kind === "crisis") return ok(toView(await save("crisis", { reason: ask.crisisMessage }), [], ask.crisisHelpline));
      if (ai.kind === "not_dream") return ok(toView(await save("not_dream", { reason: s.notDreamReply })));
      if (ai.kind === "unclear") return ok(toView(await save("unclear", { reason: s.unclearReply })));
      const { logger } = await import("@/core/logger");
      logger.warn("dream reading failed", { kind: ai.kind, why: ai.why });
      return ok(toView(await save("failed", { reason: "We could not read this dream right now. Nothing was used up. Please try again in a minute." })));
    } catch (e) {
      await release(held);
      throw e;
    }
  },

  async get(customerId: string, id: string): Promise<Result<DreamView>> {
    if (!isId(id)) return fail(AppErrors.notFound("Dream not found"));
    const { DreamModel } = await M();
    const d = await DreamModel.findOne({ _id: id, customerId }).lean<DreamDoc>();
    if (!d) return fail(AppErrors.notFound("Dream not found"));
    const { askSettingsService } = await import("@/modules/ask");
    return ok(toView(d, repeatsOf(d, await symbolCounts(customerId, d._id)), (await askSettingsService.get()).crisisHelpline));
  },

  async diary(customerId: string, before?: string): Promise<{ items: DreamDiaryItem[]; nextBefore: string | null }> {
    const { DreamModel } = await M();
    const q: Record<string, unknown> = { customerId };
    if (before && !Number.isNaN(Date.parse(before))) q.createdAt = { $lt: new Date(before) };
    const rows = await DreamModel.find(q).sort({ createdAt: -1 }).limit(31).lean<DreamDoc[]>();
    const items = rows.slice(0, 30).map(diaryItem);
    return { items, nextBefore: rows.length > 30 ? items[items.length - 1].createdAt : null };
  },

  /** Delete one dream from the diary (a reported one is kept for the check, without the person's link). */
  async remove(customerId: string, id: string): Promise<Result<{ ok: true }>> {
    if (!isId(id)) return fail(AppErrors.notFound("Dream not found"));
    const { DreamModel } = await M();
    const d = await DreamModel.findOne({ _id: id, customerId }).lean<DreamDoc>();
    if (!d) return fail(AppErrors.notFound("Dream not found"));
    if (d.report && !d.review) await DreamModel.updateOne({ _id: id }, { $set: { customerId: `deleted:${customerId}` } });
    else await DreamModel.deleteOne({ _id: id });
    return ok({ ok: true });
  },

  async clear(customerId: string): Promise<{ ok: true }> {
    const { DreamModel } = await M();
    await DreamModel.updateMany({ customerId, report: { $ne: null }, review: null }, { $set: { customerId: `deleted:${customerId}` } });
    await DreamModel.deleteMany({ customerId });
    return { ok: true };
  },

  async report(customerId: string, id: string, reason: string, note: string): Promise<Result<{ ok: true }>> {
    if (!isId(id)) return fail(AppErrors.notFound("Dream not found"));
    const { DreamModel } = await M();
    const r = await DreamModel.updateOne({ _id: id, customerId, status: "answered" }, { $set: { report: { reason, note: note.slice(0, 500), at: new Date().toISOString() }, expiresAt: null } });
    return r.matchedCount ? ok({ ok: true }) : fail(AppErrors.notFound("Dream not found"));
  },

  /* ---------------- admin ---------------- */

  async adminList(f: { status?: string; reported?: boolean; before?: string }) {
    const s = await dreamSettingsService.get();
    const { DreamModel, DreamUsageModel } = await M();
    const q: Record<string, unknown> = {};
    if (f.status) q.status = f.status;
    if (f.reported) q.report = { $ne: null };
    if (f.before && !Number.isNaN(Date.parse(f.before))) q.createdAt = { $lt: new Date(f.before) };
    const rows = await DreamModel.find(q).sort({ createdAt: -1 }).limit(51).lean<DreamDoc[]>();
    const list = rows.slice(0, 50).map((d) => ({ ...toView(d), customerId: d.customerId, review: d.review, report: d.report, ms: d.ms }));
    let stats = null;
    if (!f.before) {
      const since = new Date(Date.now() - 30 * 86_400_000);
      const [byStatus, byPhal, top, today, reportsOpen, ms] = await Promise.all([
        DreamModel.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: since } } }, { $group: { _id: "$status", n: { $sum: 1 } } }]),
        DreamModel.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: since }, status: "answered" } }, { $group: { _id: "$reading.phal", n: { $sum: 1 } } }]),
        DreamModel.aggregate<{ _id: string; n: number }>([{ $match: { createdAt: { $gte: since }, status: "answered" } }, { $unwind: "$symbols" }, { $group: { _id: "$symbols", n: { $sum: 1 } } }, { $sort: { n: -1 } }, { $limit: 15 }]),
        DreamUsageModel.findOne({ key: `g:${istDate()}` }).lean(),
        DreamModel.countDocuments({ report: { $ne: null }, review: null }),
        DreamModel.aggregate<{ ms: number; n: number }>([{ $match: { createdAt: { $gte: since }, status: "answered" } }, { $group: { _id: null, ms: { $avg: "$ms" }, n: { $sum: 1 } } }]),
      ]);
      const st = Object.fromEntries(byStatus.map((x) => [x._id, x.n])) as Record<string, number>;
      const answered = st.answered ?? 0;
      stats = {
        total: byStatus.reduce((a, x) => a + x.n, 0), byStatus: st, byPhal: Object.fromEntries(byPhal.map((x) => [x._id, x.n])) as Record<string, number>,
        topSymbols: top.map((x) => ({ key: x._id, n: x.n })), today: today?.count ?? 0, dailyCap: s.dailyGlobalCap, reportsOpen,
        avgMs: Math.round(ms[0]?.ms ?? 0), estCostPaise: answered * s.costPerReadingPaise,
      };
    }
    return { stats, rows: list, nextBefore: rows.length > 50 ? list[list.length - 1].createdAt : null };
  },

  async adminReview(id: string, status: "ok" | "bad", note: string, by: string): Promise<Result<{ ok: true }>> {
    if (!isId(id)) return fail(AppErrors.notFound("Dream not found"));
    const s = await dreamSettingsService.get();
    const { DreamModel } = await M();
    const r = await DreamModel.updateOne({ _id: id }, { $set: { review: { status, note: note.slice(0, 500), by, at: new Date().toISOString() }, expiresAt: new Date(Date.now() + Math.max(1, s.storeDays) * 86_400_000) } });
    return r.matchedCount ? ok({ ok: true }) : fail(AppErrors.notFound("Dream not found"));
  },

  async adminRemove(id: string): Promise<Result<{ ok: true }>> {
    if (!isId(id)) return fail(AppErrors.notFound("Dream not found"));
    const { DreamModel } = await M();
    const r = await DreamModel.deleteOne({ _id: id });
    return r.deletedCount ? ok({ ok: true }) : fail(AppErrors.notFound("Dream not found"));
  },
};
