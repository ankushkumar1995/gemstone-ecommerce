import "server-only";

/**
 * Voice and video consultation calls on top of the chat engine.
 *
 * The server is the only judge of "connected": it asks LiveKit who is in the
 * room (`call-<id>`), at most every SYNC_MS per call, from whatever is
 * already running (long-polls of both sides, the astrologer inbox, the sweep,
 * LiveKit webhooks). Nothing an app says can start or stop the meter.
 *
 *   both in, meter not started  → billFrom = now (the first minute is charged)
 *   one side gone while billing → gapStart = now (no minute starts in a gap)
 *   both back                   → pausedMs += gap (the minute clock moves on)
 *   gap > reconnectSec          → the call ends at gapStart (the sweep)
 *
 * Recording: sound only, both sides mixed (LiveKit egress) into the private
 * bucket at calls/<id>/<random>.ogg. Started on connect, stopped on end,
 * deleted after `calls.recordDays` unless the call was reported. Only admins
 * can play it (5-minute signed link, written to the audit log).
 */
import { randomBytes } from "crypto";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { auditService } from "@/modules/audit";
import { astroSettingsService } from "@/modules/astro-settings";
import type { CallMedia, ConsultRole, ConsultSession } from "./consult.types";
import { isCall } from "./consult.types";

type Doc = Record<string, unknown> & { _id: unknown };
const SYNC_MS = 4_000;
const nowIso = () => new Date().toISOString();

export const EMPTY_MEDIA: CallMedia = { customerIn: false, astrologerIn: false, gapStart: null, checkedAt: null, connectedAt: null };

async function M() {
  const { connectMongoose } = await import("@/core/db/mongoose");
  await connectMongoose();
  return import("./consult.model");
}

/** Is the latest LiveKit check recent enough to trust "both are in"? */
export function mediaFresh(s: ConsultSession, now = Date.now()): boolean {
  return Boolean(s.media?.checkedAt && now - Date.parse(s.media.checkedAt) < 20_000);
}

/**
 * Bring the call's media state up to date from LiveKit (throttled). Returns
 * the session after the update and what changed, so the engine can start
 * the recording or write a system message.
 */
export async function syncMedia(s: ConsultSession, out: (d: Doc | null) => ConsultSession | null, force = false): Promise<{ s: ConsultSession; started: boolean; dropped: boolean; resumed: boolean }> {
  const none = { s, started: false, dropped: false, resumed: false };
  if (!isCall(s.channel) || s.status !== "active") return none;
  const m = s.media ?? EMPTY_MEDIA;
  const now = Date.now();
  if (!force && m.checkedAt && now - Date.parse(m.checkedAt) < SYNC_MS) return none;
  const { ConsultSessionModel } = await M();
  // Claim this check (one server at a time); the media object exists from the request on.
  const since = new Date(now - (force ? 500 : SYNC_MS)).toISOString();
  const claimed = out(await ConsultSessionModel.findOneAndUpdate(
    { _id: s.id, status: "active", $or: [{ "media.checkedAt": null }, { "media.checkedAt": { $lt: since } }] },
    { $set: { "media.checkedAt": nowIso() } },
    { returnDocument: "after" },
  ).lean<Doc>());
  if (!claimed) return none;
  const { callPresence } = await import("@/core/livekit");
  const p = await callPresence(s.id, s.customerId, s.astrologerId);
  if (!p) return { ...none, s: claimed };
  const cur = claimed;
  const cm = cur.media ?? EMPTY_MEDIA;
  const at = nowIso();
  const both = p.customer && p.astrologer;
  const set: Record<string, unknown> = { "media.customerIn": p.customer, "media.astrologerIn": p.astrologer };
  if (p.customer) set["lastSeen.customer"] = at;
  if (p.astrologer) set["lastSeen.astrologer"] = at;
  const inc: Record<string, number> = {};
  let started = false, dropped = false, resumed = false;
  if (both && !cur.billFrom) {
    set.billFrom = at; set.firstReplyAt = at; set["media.connectedAt"] = at; set["media.gapStart"] = null;
    started = true;
  } else if (cur.billFrom) {
    if (both && cm.gapStart) { inc.pausedMs = Math.max(0, now - Date.parse(cm.gapStart)); set["media.gapStart"] = null; resumed = true; }
    else if (!both && !cm.gapStart) { set["media.gapStart"] = at; dropped = true; }
  }
  const changed = started || dropped || resumed || cm.customerIn !== p.customer || cm.astrologerIn !== p.astrologer;
  // Only the meter changes (start / gap) are guarded on billFrom, so two checks can never start it twice.
  const guard: Record<string, unknown> = started ? { billFrom: null } : {};
  const next = out(await ConsultSessionModel.findOneAndUpdate(
    { _id: cur.id, status: "active", ...guard },
    { $set: set, ...(Object.keys(inc).length || changed ? { $inc: { ...inc, ...(changed ? { version: 1 } : {}) } } : {}) },
    { returnDocument: "after" },
  ).lean<Doc>());
  return { s: next ?? cur, started: started && Boolean(next), dropped: dropped && Boolean(next), resumed: resumed && Boolean(next) };
}

/* ---------------- recording ---------------- */

export async function startRecording(s: ConsultSession): Promise<void> {
  const st = (await astroSettingsService.get()).calls;
  if (!st.record || s.recording) return;
  const { callRecordingConfigured, startCallRecording } = await import("@/core/livekit");
  if (!callRecordingConfigured()) return;
  const key = `calls/${s.id}/${randomBytes(16).toString("hex")}.ogg`;
  const { ConsultSessionModel } = await M();
  // Reserve first, so two servers never start two recorders.
  const reserved = await ConsultSessionModel.updateOne({ _id: s.id, recording: null }, { $set: { recording: { egressId: "", key, status: "recording", startedAt: nowIso(), endedAt: null, deleteAfter: new Date(Date.now() + st.recordDays * 86_400_000).toISOString() } } });
  if (!reserved.modifiedCount) return;
  try {
    const egressId = await startCallRecording(s.id, key);
    await ConsultSessionModel.updateOne({ _id: s.id }, { $set: { "recording.egressId": egressId } });
  } catch (e) {
    await ConsultSessionModel.updateOne({ _id: s.id }, { $set: { "recording.status": "failed", "recording.endedAt": nowIso() } });
    const { logger } = await import("@/core/logger");
    logger.warn("call recording did not start", { sessionId: s.id, error: e instanceof Error ? e.message.slice(0, 200) : String(e) });
  }
}

/** Call ended: stop the recorder and close the room (both disconnect at once). */
export async function wrapUp(s: ConsultSession): Promise<void> {
  if (!isCall(s.channel)) return;
  const { closeCallRoom, stopEgress } = await import("@/core/livekit");
  const { ConsultSessionModel } = await M();
  if (s.recording?.status === "recording") {
    if (s.recording.egressId) await stopEgress(s.recording.egressId).catch(() => undefined);
    await ConsultSessionModel.updateOne({ _id: s.id, "recording.status": "recording" }, { $set: { "recording.status": "done", "recording.endedAt": nowIso() } });
  }
  await closeCallRoom(s.id);
}

/** Delete recordings past their keep date (reported calls are kept). Throttled to once an hour. */
let lastCleanup = 0;
export async function cleanupRecordings(): Promise<number> {
  if (Date.now() - lastCleanup < 3_600_000) return 0;
  lastCleanup = Date.now();
  const { isS3Configured, getS3, getBucket } = await import("@/core/storage/s3");
  if (!isS3Configured()) return 0;
  const { DeleteObjectCommand } = await import("@aws-sdk/client-s3");
  const { ConsultSessionModel } = await M();
  const rows = await ConsultSessionModel.find({ "recording.status": { $in: ["done", "failed"] }, "recording.deleteAfter": { $lt: nowIso() }, "reports.0": { $exists: false } }).select("recording").limit(100).lean<Doc[]>();
  let n = 0;
  for (const r of rows) {
    const key = (r.recording as { key?: string } | null)?.key;
    if (key) await getS3().send(new DeleteObjectCommand({ Bucket: getBucket(), Key: key })).catch(() => undefined);
    await ConsultSessionModel.updateOne({ _id: r._id }, { $set: { "recording.status": "deleted" } });
    n++;
  }
  return n;
}

/** Admin: a 5-minute link to play a call recording (audited). */
export async function recordingLink(id: string, adminName: string): Promise<Result<{ url: string; expiresIn: number; startedAt: string; endedAt: string | null }>> {
  if (!/^[a-f0-9]{24}$/i.test(id)) return fail(AppErrors.notFound("Call not found"));
  const { ConsultSessionModel } = await M();
  const d = await ConsultSessionModel.findById(id).select("sessionNumber recording channel").lean<Doc>();
  const rec = d?.recording as ConsultSession["recording"];
  if (!d || !rec) return fail(AppErrors.notFound("This call has no recording"));
  if (rec.status === "deleted") return fail(AppErrors.notFound("This recording was deleted after the keep period"));
  if (rec.status === "failed") return fail(AppErrors.notFound("The recording could not be made for this call"));
  if (rec.status === "recording") return fail(AppErrors.validation("The call is still going on"));
  const { getS3, getBucket } = await import("@/core/storage/s3");
  const { GetObjectCommand } = await import("@aws-sdk/client-s3");
  const { getSignedUrl } = await import("@aws-sdk/s3-request-presigner");
  const url = await getSignedUrl(getS3(), new GetObjectCommand({ Bucket: getBucket(), Key: rec.key, ResponseContentType: "audio/ogg", ResponseCacheControl: "private, no-store" }), { expiresIn: 300 });
  await auditService.record({ action: "update", entity: "consultation", entityId: id, entityLabel: String(d.sessionNumber), summary: `Played the recording of call ${String(d.sessionNumber)}`, actor: adminName }).catch(() => undefined);
  return ok({ url, expiresIn: 300, startedAt: rec.startedAt, endedAt: rec.endedAt });
}

/* ---------------- join token ---------------- */

export async function joinToken(s: ConsultSession, role: ConsultRole, name: string): Promise<Result<{ url: string; token: string; video: boolean; identity: string; other: string }>> {
  if (!isCall(s.channel)) return fail(AppErrors.validation("This is a chat, not a call."));
  if (s.status !== "active") return fail(AppErrors.validation(s.status === "requested" ? "Wait for the astrologer to answer." : "This call has ended.", { reason: "NOT_ACTIVE" }));
  const { callToken, callIdentity, callsConfigured } = await import("@/core/livekit");
  if (!callsConfigured()) return fail(AppErrors.validation("Calls are not available right now.", { reason: "OFF" }));
  const video = s.channel === "video";
  const t = await callToken(s.id, role, role === "customer" ? s.customerId : s.astrologerId, name, video);
  return ok({ url: t.url, token: t.token, video, identity: t.identity, other: callIdentity(role === "customer" ? "astrologer" : "customer", role === "customer" ? s.astrologerId : s.customerId) });
}
