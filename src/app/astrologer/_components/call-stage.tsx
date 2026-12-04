"use client";
/**
 * Voice / video consultation call, astrologer side (browser, LiveKit).
 *
 *   • Joins the call room as soon as the call is accepted (token from the
 *     server, valid only for this call and only while it is on).
 *   • Mic always, camera on a video call; both can be switched off.
 *   • The server decides "connected" and the meter from the room itself;
 *     this screen only shows it: waiting for the customer (with the time
 *     left to join), connected (talk time), the customer reconnecting.
 *   • A drop on this side reconnects by itself (LiveKit), then with a fresh
 *     token, a few times. The call ends for both when either ends it or the
 *     server closes it.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, CameraOff, Loader2, Mic, MicOff, PhoneOff, ShieldCheck, Signal, WifiOff } from "lucide-react";
import { Room, RoomEvent, Track, type RemoteTrack } from "livekit-client";
import { AdminButton, Avatar } from "@/app/admin/_components";
import { partnerApi, type SessionView } from "@/lib/astrologer-api";

type Join = { url: string; token: string; video: boolean; identity: string; other: string };
type Phase = "joining" | "in" | "reconnecting" | "failed";

const clock = (secs: number) => {
  const s = Math.max(0, Math.floor(secs));
  const m = Math.floor(s / 60);
  return `${m}:${String(s % 60).padStart(2, "0")}`;
};

/** Talk time the server bills from: since connect, minus every gap (and the open one). */
export function talkSeconds(s: SessionView, serverNow: number): number {
  if (!s.billFrom) return 0;
  const end = s.endedAt ? Date.parse(s.endedAt) : serverNow;
  const gapOpen = s.call?.gapStart && !s.endedAt ? Math.max(0, end - Date.parse(s.call.gapStart)) : 0;
  return Math.max(0, (end - Date.parse(s.billFrom) - (s.call?.pausedMs ?? 0) - gapOpen) / 1000);
}

export function CallStage({ session, serverNow, onEnd }: { session: SessionView; serverNow: number; onEnd: () => void }) {
  const video = session.channel === "video";
  const active = session.status === "active";
  const [phase, setPhase] = useState<Phase>("joining");
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(video);
  const [remoteVideo, setRemoteVideo] = useState(false);
  const [error, setError] = useState("");
  const roomRef = useRef<Room | null>(null);
  const localRef = useRef<HTMLVideoElement>(null);
  const remoteRef = useRef<HTMLVideoElement>(null);
  const audioBox = useRef<HTMLDivElement>(null);

  // Join once the call is on; leave when it ends.
  useEffect(() => {
    if (!active) return;
    let alive = true;
    let tries = 0;
    let retry: ReturnType<typeof setTimeout> | undefined;
    const audioEls = new Set<HTMLMediaElement>();

    const join = async () => {
      if (!alive) return;
      setPhase(tries ? "reconnecting" : "joining");
      const res = await partnerApi.consult.act<{ join: Join }>(session.id, "call");
      if (!alive) return;
      if (!res.ok) {
        if (++tries > 4) { setPhase("failed"); setError(res.message); return; }
        retry = setTimeout(() => void join(), 2000 * tries);
        return;
      }
      const j = res.data.join;
      const room = new Room({ adaptiveStream: true, dynacast: true, audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      roomRef.current = room;
      const isOther = (identity: string) => identity === j.other;
      room.on(RoomEvent.TrackSubscribed, (track: RemoteTrack, _pub, p) => {
        if (!isOther(p.identity)) return;
        if (track.kind === Track.Kind.Audio) {
          const el = track.attach();
          audioEls.add(el);
          audioBox.current?.appendChild(el);
        } else if (track.kind === Track.Kind.Video && remoteRef.current) {
          track.attach(remoteRef.current);
          setRemoteVideo(true);
        }
      });
      room.on(RoomEvent.TrackUnsubscribed, (track: RemoteTrack) => {
        track.detach().forEach((el) => { audioEls.delete(el); if (el.tagName === "AUDIO") el.remove(); });
        if (track.kind === Track.Kind.Video) setRemoteVideo(false);
      });
      room.on(RoomEvent.Reconnecting, () => setPhase("reconnecting"));
      room.on(RoomEvent.Reconnected, () => setPhase("in"));
      room.on(RoomEvent.Disconnected, () => {
        if (roomRef.current !== room) return;
        roomRef.current = null;
        if (!alive) return;
        // Dropped for good (network, server): a fresh token, a few times.
        if (++tries > 4) { setPhase("failed"); setError("Could not stay connected. Check your internet."); return; }
        retry = setTimeout(() => void join(), 1500);
      });
      try {
        await room.connect(j.url, j.token, { autoSubscribe: true });
        if (!alive) { await room.disconnect(); return; }
        await room.localParticipant.setMicrophoneEnabled(true);
        if (j.video) {
          const pub = await room.localParticipant.setCameraEnabled(true, { resolution: { width: 1280, height: 720, frameRate: 24 } });
          const t = pub?.track;
          if (t && localRef.current) t.attach(localRef.current);
        }
        tries = 0;
        setError("");
        setPhase("in");
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        roomRef.current = null;
        await room.disconnect().catch(() => undefined);
        if (/Permission|NotAllowed/i.test(msg)) { setPhase("failed"); setError(`Allow the ${j.video ? "camera and microphone" : "microphone"} for this site in the browser (the lock icon in the address bar), then reload.`); return; }
        if (++tries > 4) { setPhase("failed"); setError("Could not connect the call. Check your internet."); return; }
        retry = setTimeout(() => void join(), 2000);
      }
    };
    void join();
    return () => {
      alive = false;
      clearTimeout(retry);
      const r = roomRef.current;
      roomRef.current = null;
      void r?.disconnect();
      audioEls.forEach((el) => el.remove());
    };
  }, [active, session.id]);


  async function toggleMic() {
    const r = roomRef.current;
    if (!r) return;
    await r.localParticipant.setMicrophoneEnabled(!mic).catch(() => undefined);
    setMic(!mic);
  }
  async function toggleCam() {
    const r = roomRef.current;
    if (!r) return;
    const pub = await r.localParticipant.setCameraEnabled(!cam).catch(() => undefined);
    if (!cam && pub?.track && localRef.current) pub.track.attach(localRef.current);
    setCam(!cam);
  }

  const c = session.call;
  const talk = talkSeconds(session, serverNow);
  const joinLeft = c?.joinBy ? Math.max(0, Math.ceil((Date.parse(c.joinBy) - serverNow) / 1000)) : 0;
  const gapLeft = c?.gapStart ? Math.max(0, c.reconnectSec - Math.floor((serverNow - Date.parse(c.gapStart)) / 1000)) : 0;
  const status = !active ? "Call ended"
    : phase === "failed" ? "Not connected"
    : phase === "joining" ? "Joining the call…"
    : phase === "reconnecting" ? "Your connection dropped. Reconnecting…"
    : !session.billFrom ? (c?.otherIn ? "Connecting…" : `Waiting for ${session.customer.name} to join${joinLeft ? ` (${joinLeft}s)` : ""}`)
    : c?.gapStart ? (c.otherIn ? "You were away. Billing is paused." : `${session.customer.name} lost connection. Billing is paused${gapLeft ? ` (${gapLeft}s to come back)` : ""}`)
    : "Connected";

  return (
    <div className="flex h-[min(70vh,640px)] min-w-0 flex-col overflow-hidden rounded-2xl" style={{ background: "#1b0b33" }}>
      <div className="relative flex-1">
        {video ? (
          <video ref={remoteRef} autoPlay playsInline className={`absolute inset-0 h-full w-full object-cover ${remoteVideo ? "" : "opacity-0"}`} />
        ) : null}
        {(!video || !remoteVideo) && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-white">
            <div className={session.billFrom && !c?.gapStart && active ? "rounded-full ring-4 ring-emerald-400/60" : "rounded-full ring-4 ring-white/10"}>
              <Avatar name={session.customer.name} size={96} />
            </div>
            <p className="text-lg font-semibold">{session.customer.name}</p>
          </div>
        )}
        {video && (
          <video ref={localRef} autoPlay playsInline muted className={`absolute bottom-3 right-3 h-36 w-24 rounded-xl border-2 border-white/40 bg-black object-cover sm:h-40 sm:w-28 ${cam ? "" : "opacity-0"}`} style={{ transform: "scaleX(-1)" }} />
        )}
        <div className="absolute inset-x-0 top-0 flex items-center gap-2 bg-gradient-to-b from-black/60 to-transparent px-4 py-3 text-sm text-white">
          {phase === "reconnecting" || c?.gapStart ? <WifiOff size={15} className="text-amber-300" /> : phase === "in" && session.billFrom ? <Signal size={15} className="text-emerald-300" /> : <Loader2 size={15} className="animate-spin" />}
          <span className="flex-1" role="status" aria-live="polite">{status}</span>
          {session.billFrom && <span className="font-semibold tabular-nums">{clock(talk)}</span>}
        </div>
        {c?.recording && active && (
          <div className="absolute left-4 top-12 flex items-center gap-1.5 rounded-full bg-black/50 px-2.5 py-1 text-xs text-white">
            <span className="h-2 w-2 animate-pulse rounded-full bg-rose-500" /> Recorded for safety
          </div>
        )}
        {error && <div className="absolute inset-x-4 bottom-4 rounded-lg bg-rose-600/90 px-3 py-2 text-sm text-white">{error}</div>}
      </div>
      <div ref={audioBox} className="hidden" />
      {active && (
        <div className="flex items-center justify-center gap-3 border-t border-white/10 px-4 py-3">
          <AdminButton variant="outline" onClick={() => void toggleMic()} aria-label={mic ? "Mute" : "Unmute"} className="!bg-white/10 !text-white">{mic ? <Mic size={18} /> : <MicOff size={18} />}{mic ? "Mute" : "Unmute"}</AdminButton>
          {video && <AdminButton variant="outline" onClick={() => void toggleCam()} aria-label={cam ? "Camera off" : "Camera on"} className="!bg-white/10 !text-white">{cam ? <Camera size={18} /> : <CameraOff size={18} />}{cam ? "Camera off" : "Camera on"}</AdminButton>}
          <AdminButton variant="danger" onClick={onEnd} aria-label="End call"><PhoneOff size={18} /> End call</AdminButton>
        </div>
      )}
      {active && <p className="flex items-center justify-center gap-1.5 pb-2 text-[11px] text-white/50"><ShieldCheck size={12} /> Numbers stay private. Keep this tab open during the call.</p>}
    </div>
  );
}
