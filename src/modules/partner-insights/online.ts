import "server-only";

/**
 * Online time per IST day. `addOnline(id, fromIso, toIso)` adds the time
 * between two presence events, split at IST midnight. A gap longer than
 * MAX_GAP_MS means the panel was asleep or closed, so only MAX_GAP_MS counts.
 */
import { logger } from "@/core/logger";

const IST_MS = 330 * 60_000;
const MAX_GAP_MS = 60_000;

/** IST calendar day of a time, "YYYY-MM-DD". */
export const istDay = (ms: number) => new Date(ms + IST_MS).toISOString().slice(0, 10);
/** Start of an IST day in UTC ms. */
export const istDayStart = (day: string) => Date.parse(`${day}T00:00:00.000Z`) - IST_MS;

export async function addOnline(astrologerId: string, fromIso: string | null | undefined, toIso: string): Promise<void> {
  if (!fromIso) return;
  const to = Date.parse(toIso);
  const from = Math.max(Date.parse(fromIso), to - MAX_GAP_MS);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) return;
  try {
    const { connectMongoose } = await import("@/core/db/mongoose");
    await connectMongoose();
    const { OnlineDayModel } = await import("./online.model");
    let cur = from;
    while (cur < to) {
      const day = istDay(cur);
      const end = Math.min(to, istDayStart(day) + 86_400_000);
      const sec = Math.round((end - cur) / 1000);
      if (sec > 0) {
        await OnlineDayModel.updateOne(
          { astrologerId, day },
          { $inc: { seconds: sec }, $set: { updatedAt: toIso }, $setOnInsert: { expiresAt: new Date(istDayStart(day) + 400 * 86_400_000) } },
          { upsert: true },
        );
      }
      cur = end;
    }
  } catch (e) {
    // Never block presence on this.
    logger.warn("online time not recorded", { astrologerId, error: e instanceof Error ? e.message : String(e) });
  }
}

/** Seconds online per day for the last `days` IST days (oldest first), plus a live part for an open session. */
export async function onlineDays(astrologerId: string, days: number, live?: { online: boolean; lastHeartbeatAt?: string | null }): Promise<{ day: string; seconds: number }[]> {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  const { OnlineDayModel } = await import("./online.model");
  const now = Date.now();
  const keys = Array.from({ length: days }, (_, i) => istDay(now - (days - 1 - i) * 86_400_000));
  const rows = await OnlineDayModel.find({ astrologerId, day: { $in: keys } }).select("day seconds").lean<{ day: string; seconds: number }[]>();
  const by = new Map(rows.map((r) => [r.day, r.seconds]));
  const out = keys.map((day) => ({ day, seconds: by.get(day) ?? 0 }));
  // Time since the last heartbeat is not written yet.
  if (live?.online && live.lastHeartbeatAt) {
    const gap = Math.min(MAX_GAP_MS, now - Date.parse(live.lastHeartbeatAt));
    if (gap > 0 && gap < MAX_GAP_MS) out[out.length - 1].seconds += Math.round(gap / 1000);
  }
  return out;
}
