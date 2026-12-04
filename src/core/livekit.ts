import "server-only";

/**
 * LiveKit (live video) helpers. Server-only.
 *
 * Flow (works for viewers in Expo Go, no native module):
 *   astrologer's browser ──WebRTC──▶ LiveKit room "live-<id>"
 *   LiveKit egress ──HLS segments──▶ storage  live/<id>/r<run>/…
 *   app (expo-video) plays  live/<id>/r<run>/live.m3u8  (5-10 s behind)
 *
 * Cost: the egress is billed per minute (video ~4x audio), so the live service
 * runs it only while someone watches. Storage is the main S3 bucket, or an
 * S3-compatible bucket with free downloads (Cloudflare R2) via LIVE_S3_*.
 *
 * Everything is optional: without LIVEKIT_* env the live simply has no video.
 */
import {
  AccessToken, AudioCodec, EgressClient, EgressStatus, EncodedFileOutput, EncodedFileType, EncodingOptions, RoomConfiguration, RoomServiceClient, S3Upload,
  SegmentedFileOutput, SegmentedFileProtocol, TrackSource, VideoCodec, WebhookReceiver, type WebhookEvent,
} from "livekit-server-sdk";
import { env } from "@/core/config/env";
import { getBucket, getRegion, isS3Configured, publicUrl } from "@/core/storage/s3";

/** Own live storage (R2 or another S3-compatible bucket) is complete. */
function ownStorage(): boolean {
  return Boolean(env.LIVE_S3_BUCKET && env.LIVE_S3_ENDPOINT && env.LIVE_PUBLIC_URL && env.LIVE_S3_ACCESS_KEY_ID && env.LIVE_S3_SECRET_ACCESS_KEY);
}

export function liveVideoConfigured(): boolean {
  return Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET && (ownStorage() || isS3Configured()));
}

export const liveRoomName = (liveId: string) => `live-${liveId}`;
/** Live id from a room name, or null when the room is not a live. */
export const liveIdOfRoom = (room: string | undefined | null) => (room && /^live-[a-f0-9]{24}$/i.test(room) ? room.slice(5) : null);
export const publisherIdentity = (astrologerId: string) => `astro-${astrologerId}`;

const folder = (liveId: string, run: number) => `live/${liveId}/r${run}`;

/** Sliding-window playlist of one recorder run. */
export function liveHlsUrl(liveId: string, run: number): string {
  const key = `${folder(liveId, run)}/live.m3u8`;
  return ownStorage() ? `${env.LIVE_PUBLIC_URL!.replace(/\/+$/, "")}/${key}` : publicUrl(key);
}

/**
 * Token for the astrologer's browser: may publish camera + mic in this live's
 * room only. The room closes 20 s after they leave, which also ends the recorder.
 */
export async function publisherToken(liveId: string, astrologerId: string, name: string): Promise<{ url: string; token: string }> {
  const at = new AccessToken(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!, { identity: publisherIdentity(astrologerId), name, ttl: "4h" });
  at.addGrant({ roomJoin: true, room: liveRoomName(liveId), canPublish: true, canSubscribe: false, canPublishData: false });
  // No participant cap here: real-time viewers join the same room (the server caps them).
  at.roomConfig = new RoomConfiguration({ departureTimeout: 20, emptyTimeout: 60 });
  return { url: env.LIVEKIT_URL!, token: await at.toJwt() };
}

function httpHost(): string {
  return env.LIVEKIT_URL!.replace(/^wss:/, "https:").replace(/^ws:/, "http:");
}
const egressClient = () => new EgressClient(httpHost(), env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!);

function upload(): S3Upload {
  if (ownStorage()) {
    return new S3Upload({
      accessKey: env.LIVE_S3_ACCESS_KEY_ID!,
      secret: env.LIVE_S3_SECRET_ACCESS_KEY!,
      region: env.LIVE_S3_REGION ?? "auto",
      endpoint: env.LIVE_S3_ENDPOINT!,
      bucket: env.LIVE_S3_BUCKET!,
      forcePathStyle: true,
    });
  }
  return new S3Upload({
    accessKey: env.LIVE_S3_ACCESS_KEY_ID ?? env.AWS_ACCESS_KEY_ID!,
    secret: env.LIVE_S3_SECRET_ACCESS_KEY ?? env.AWS_SECRET_ACCESS_KEY!,
    region: getRegion(),
    bucket: getBucket(),
  });
}

export interface RecorderOptions {
  astrologerId: string;
  kind: "video" | "audio";
  orientation: "portrait" | "landscape";
  quality: "540p" | "720p";
}

/** Canvas matches the camera (portrait phone or landscape webcam), so the app fills the screen without bars. */
function encoding(o: RecorderOptions): EncodingOptions {
  if (o.kind === "audio") return new EncodingOptions({ audioCodec: AudioCodec.AAC, audioBitrate: 64, audioFrequency: 48000 });
  const hi = o.quality === "720p";
  const [long, short] = hi ? [1280, 720] : [960, 540];
  const portrait = o.orientation === "portrait";
  return new EncodingOptions({
    width: portrait ? short : long,
    height: portrait ? long : short,
    framerate: hi ? 30 : 24,
    videoCodec: VideoCodec.H264_HIGH,
    videoBitrate: hi ? 2800 : 1400,
    keyFrameInterval: 2,
    audioCodec: AudioCodec.AAC,
    audioBitrate: 64,
    audioFrequency: 48000,
  });
}

/** Start writing the room to HLS (one folder per run). Returns the egress id. */
export async function startHlsEgress(liveId: string, run: number, o: RecorderOptions): Promise<string> {
  const dir = folder(liveId, run);
  const output = new SegmentedFileOutput({
    protocol: SegmentedFileProtocol.HLS_PROTOCOL,
    filenamePrefix: `${dir}/seg`,
    playlistName: `${dir}/index.m3u8`,
    livePlaylistName: `${dir}/live.m3u8`,
    segmentDuration: 2,
    output: { case: "s3", value: upload() },
  });
  // Video: record the astrologer's own camera + mic (no page render in between,
  // so sharper picture and sound in sync). Audio: a mic-only mix.
  const info = o.kind === "video"
    ? await egressClient().startParticipantEgress(liveRoomName(liveId), publisherIdentity(o.astrologerId), { segments: output }, { encodingOptions: encoding(o) })
    : await egressClient().startRoomCompositeEgress(liveRoomName(liveId), output, { layout: "speaker", audioOnly: true, encodingOptions: encoding(o) });
  return info.egressId;
}

/* ---------------- real-time viewers (WebRTC) ---------------- */

const roomClient = () => new RoomServiceClient(httpHost(), env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!);
export const viewerIdentity = (customerId: string) => `viewer-${customerId}`;

/**
 * Token for one viewer: may only watch and listen in this live's room
 * (no camera, no mic, no data). Short-lived; LiveKit refreshes it while connected.
 */
export async function viewerToken(liveId: string, customerId: string, name: string): Promise<{ url: string; token: string }> {
  const at = new AccessToken(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!, { identity: viewerIdentity(customerId), name, ttl: "30m" });
  at.addGrant({ roomJoin: true, room: liveRoomName(liveId), canPublish: false, canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false });
  return { url: env.LIVEKIT_URL!, token: await at.toJwt() };
}

/** People connected to the room right now (astrologer + real-time viewers). */
export async function roomViewerCount(liveId: string): Promise<number> {
  try {
    const list = await roomClient().listParticipants(liveRoomName(liveId));
    return list.filter((p) => p.identity.startsWith("viewer-")).length;
  } catch {
    return 0; // room not created yet
  }
}

/** Close the room: everyone is disconnected at once (live ended). */
export async function closeRoom(liveId: string): Promise<void> {
  await roomClient().deleteRoom(liveRoomName(liveId));
}

export async function stopEgress(egressId: string): Promise<void> {
  await egressClient().stopEgress(egressId);
}

/** Recorders running (or starting) for lives right now. */
export async function activeLiveEgress(): Promise<{ egressId: string; liveId: string }[]> {
  const list = await egressClient().listEgress({ active: true });
  return list
    .filter((e) => e.status === EgressStatus.EGRESS_STARTING || e.status === EgressStatus.EGRESS_ACTIVE)
    .map((e) => ({ egressId: e.egressId, liveId: liveIdOfRoom(e.roomName) }))
    .filter((e): e is { egressId: string; liveId: string } => Boolean(e.liveId));
}

/** Verify and parse a LiveKit webhook (signed with our API key/secret). */
export async function receiveWebhook(body: string, auth: string | null): Promise<WebhookEvent> {
  const r = new WebhookReceiver(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!);
  return r.receive(body, auth ?? undefined);
}

/* ---------------- consultation calls (voice / video) ---------------- */

/**
 * One private room per call: `call-<sessionId>`. Only the two people get a
 * token (customer `cust-<id>`, astrologer `astro-<id>`), each may publish
 * their mic (and camera on a video call) and nothing else. The room closes
 * soon after both leave; the server also closes it when the call ends.
 */
export const callRoomName = (sessionId: string) => `call-${sessionId}`;
export const callIdOfRoom = (room: string | undefined | null) => (room && /^call-[a-f0-9]{24}$/i.test(room) ? room.slice(5) : null);
export const callIdentity = (role: "customer" | "astrologer", id: string) => `${role === "customer" ? "cust" : "astro"}-${id}`;

export function callsConfigured(): boolean {
  return Boolean(env.LIVEKIT_URL && env.LIVEKIT_API_KEY && env.LIVEKIT_API_SECRET);
}

export async function callToken(sessionId: string, role: "customer" | "astrologer", id: string, name: string, video: boolean): Promise<{ url: string; token: string; identity: string; room: string }> {
  const identity = callIdentity(role, id);
  const room = callRoomName(sessionId);
  const at = new AccessToken(env.LIVEKIT_API_KEY!, env.LIVEKIT_API_SECRET!, { identity, name, ttl: "3h" });
  at.addGrant({
    roomJoin: true, room, canPublish: true, canSubscribe: true, canPublishData: false, canUpdateOwnMetadata: false,
    canPublishSources: video ? [TrackSource.MICROPHONE, TrackSource.CAMERA] : [TrackSource.MICROPHONE],
  });
  at.roomConfig = new RoomConfiguration({ departureTimeout: 30, emptyTimeout: 120 });
  return { url: env.LIVEKIT_URL!, token: await at.toJwt(), identity, room };
}

/** Who is in the call room right now (null when LiveKit cannot be asked). */
export async function callPresence(sessionId: string, customerId: string, astrologerId: string): Promise<{ customer: boolean; astrologer: boolean } | null> {
  try {
    const list = await roomClient().listParticipants(callRoomName(sessionId));
    const ids = new Set(list.map((p) => p.identity));
    return { customer: ids.has(callIdentity("customer", customerId)), astrologer: ids.has(callIdentity("astrologer", astrologerId)) };
  } catch (e) {
    // The room is not created until someone joins: nobody is in.
    if (/not.?found|does not exist|404/i.test(e instanceof Error ? e.message : String(e))) return { customer: false, astrologer: false };
    return null;
  }
}

export async function closeCallRoom(sessionId: string): Promise<void> {
  await roomClient().deleteRoom(callRoomName(sessionId)).catch(() => undefined);
}

/** Main (private) bucket upload for recordings; never the public live bucket. */
function privateUpload(): S3Upload {
  return new S3Upload({ accessKey: env.AWS_ACCESS_KEY_ID!, secret: env.AWS_SECRET_ACCESS_KEY!, region: getRegion(), bucket: getBucket() });
}
export const callRecordingConfigured = () => callsConfigured() && isS3Configured();

/** Start recording the call's sound (both sides mixed) to `key`. Returns the egress id. */
export async function startCallRecording(sessionId: string, key: string): Promise<string> {
  const output = new EncodedFileOutput({ fileType: EncodedFileType.OGG, filepath: key, output: { case: "s3", value: privateUpload() } });
  const info = await egressClient().startRoomCompositeEgress(callRoomName(sessionId), output, {
    audioOnly: true, encodingOptions: new EncodingOptions({ audioCodec: AudioCodec.OPUS, audioBitrate: 32, audioFrequency: 48000 }),
  });
  return info.egressId;
}
export { EgressStatus };
