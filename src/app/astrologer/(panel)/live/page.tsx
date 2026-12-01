"use client";

/**
 * Go live (partner panel).
 *
 * Not live: start a live now or schedule one, see scheduled and past lives.
 * Live: the console. A long-poll loop on GET /live/:id brings comments, gifts,
 * joins and the question queue within about a second. The astrologer can
 * reply in the comments, pin / hide / mute, turn comments or questions on and
 * off, set slow mode, answer questions one by one, and end the live.
 *
 * Video: camera or audio-only through LiveKit (see CameraCard). Without
 * LiveKit set up, viewers see the astrologer's photo with the live chat.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { Ban, BarChart3, CalendarClock, Check, Eye, EyeOff, Gift, Heart, IndianRupee, MessageSquare, Mic, MicOff, Pencil, Pin, Radio, Reply, Send, SkipForward, Sparkles, Users, Zap, Video, VideoOff, VolumeX, WifiOff, X } from "lucide-react";
import { AdminButton, AdminInput, AdminSelect, AdminTextarea, Badge, Card, ConfirmDialog, Field, Modal, PageHeader, StatsSkeleton, Toggle, useAdminToast, useOnMount } from "@/app/admin/_components";
import { partnerApi, type LiveEvent, type LiveQueueItem, type LiveTemplates, type LiveView } from "@/lib/astrologer-api";
import { LIVE_TAGS } from "@/modules/live/live.types";
import { usePartner } from "../../_components/partner-context";
import { useConsultInbox } from "../../_components/consult-inbox";
import { LiveReportCard } from "../../_components/live-report";
import {
  BACKGROUND_IMAGES, BEAUTY_PRESETS, DEFAULT_LOOK, backgroundImage, beautyTrack, isEyeContactCamera, listDevices, loadCameraMode, loadDevices, loadLook,
  openCamera, paramsOf, saveCameraMode, saveDevices, saveLook, supportsBeauty,
  type BackgroundChoice, type BeautyTrack, type DeviceChoice, type Look,
} from "../../_components/camera-effects";
import { loadCoachOn, saveCoachOn, useEyeCoach } from "../../_components/eye-coach";

const inr = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const clock = (secs: number) => {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), r = s % 60;
  return `${h ? `${h}:` : ""}${String(m).padStart(h ? 2 : 1, "0")}:${String(r).padStart(2, "0")}`;
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "-");
const newClientId = () => { try { return crypto.randomUUID().replace(/-/g, ""); } catch { return `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`; } };
const MAX_EVENTS = 400;

export default function LivePage() {
  const { me, loading } = usePartner();
  const inbox = useConsultInbox();
  const [data, setData] = useState<{ current: LiveView | null; scheduled: LiveView[]; past: LiveView[] } | null>(null);
  const [ended, setEnded] = useState<LiveView | null>(null);

  const load = useCallback(async () => {
    const r = await partnerApi.live.mine();
    if (r.ok) setData(r.data);
  }, []);
  useOnMount(() => { void load(); });

  // The inbox poll notices a live started in another tab.
  const liveId = inbox.live?.id ?? null;
  useEffect(() => {
    if (liveId && data && data.current?.id !== liveId) {
      const t = setTimeout(() => void load(), 0);
      return () => clearTimeout(t);
    }
  }, [liveId, data, load]);

  if (loading || !me || !data) return <StatsSkeleton count={3} />;
  if (me.status !== "approved") {
    return (
      <div className="space-y-6">
        <PageHeader title="Go live" />
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>Lives open after your profile is approved.</p></Card>
      </div>
    );
  }
  if (ended) return <EndedSummary s={ended} onDone={() => { setEnded(null); void load(); }} />;
  if (data.current) return <LiveConsole key={data.current.id} first={data.current} onEnded={(s) => { setEnded(s); inbox.refresh(); }} />;
  return <LiveSetup data={data} reload={load} onLive={() => { void load(); inbox.refresh(); }} />;
}

/* ------------------------------------------------------------------ */

function LiveSetup({ data, reload, onLive }: { data: { scheduled: LiveView[]; past: LiveView[] }; reload: () => Promise<void>; onLive: () => void }) {
  const { toast } = useAdminToast();
  const inbox = useConsultInbox();
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [later, setLater] = useState(false);
  const [at, setAt] = useState("");
  const [tags, setTags] = useState<string[]>([]);

  async function submit() {
    if (title.trim().length < 3) return toast("Add a title (at least 3 characters)", "error");
    if (inbox.active) return toast("Finish your live chat before going live.", "error");
    let scheduledAt: string | null = null;
    if (later) {
      const t = Date.parse(at);
      if (!Number.isFinite(t)) return toast("Pick a date and time", "error");
      scheduledAt = new Date(t).toISOString();
    }
    const r = await partnerApi.live.create({ title: title.trim(), topic: topic.trim() || undefined, tags, scheduledAt });
    if (!r.ok) return toast(r.message, "error");
    setTitle(""); setTopic(""); setAt(""); setTags([]);
    if (r.data.live.status === "live") { toast("You are live.", "success"); onLive(); }
    else { toast(`Scheduled for ${when(r.data.live.scheduledAt)}.`, "success"); await reload(); }
  }

  async function act(s: LiveView, action: "start" | "cancel") {
    const r = await partnerApi.live.act(s.id, action);
    if (!r.ok) return toast(r.message, "error");
    if (action === "start") { toast("You are live.", "success"); onLive(); }
    else { toast("Scheduled live cancelled.", "info"); await reload(); }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Go live" subtitle="Answer questions for everyone at once. Viewers can comment, ask and send gifts." />
      <Card className="space-y-4 p-5">
        <Field label="Title" hint="Viewers see this on the Live tab">
          <AdminInput value={title} onChange={(e) => setTitle(e.target.value)} maxLength={80} placeholder="For example: Saturn transit, what it means for you" />
        </Field>
        <Field label="Topic (optional)">
          <AdminTextarea value={topic} onChange={(e) => setTopic(e.target.value)} rows={2} maxLength={200} placeholder="Career, marriage, remedies…" />
        </Field>
        <Field label="Topics (up to 3)" hint="Viewers filter the Live tab by these">
          <div className="flex flex-wrap gap-2">
            {LIVE_TAGS.map((t) => {
              const on = tags.includes(t);
              return (
                <button key={t} type="button" aria-pressed={on}
                  onClick={() => setTags((cur) => (on ? cur.filter((x) => x !== t) : cur.length >= 3 ? cur : [...cur, t]))}
                  className="rounded-full border px-3 py-1 text-xs font-medium"
                  style={{ borderColor: on ? "var(--a-gold)" : "var(--a-border)", background: on ? "var(--a-gold-soft)" : undefined, color: "var(--a-fg)", opacity: !on && tags.length >= 3 ? 0.5 : 1 }}>
                  {t}
                </button>
              );
            })}
          </div>
        </Field>
        <div className="flex flex-wrap items-center gap-4">
          <Toggle checked={later} onChange={setLater} label="Schedule for later" />
          {later && <AdminInput type="datetime-local" value={at} onChange={(e) => setAt(e.target.value)} className="w-60" aria-label="Start time" />}
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>
          Video is not connected yet: viewers see your photo and the live chat, and you answer by typing. Chat requests pause while you are live.
        </p>
        <AdminButton onClick={submit}>{later ? <><CalendarClock size={16} /> Schedule live</> : <><Radio size={16} /> Go live now</>}</AdminButton>
      </Card>

      {data.scheduled.length > 0 && (
        <Card className="p-5">
          <p className="mb-3 text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Scheduled</p>
          <ul className="divide-y" style={{ borderColor: "var(--a-border)" }}>
            {data.scheduled.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3">
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium" style={{ color: "var(--a-fg)" }}>{s.title}</p>
                  <p className="text-xs" style={{ color: "var(--a-muted)" }}>{when(s.scheduledAt)} · {s.stats?.reminderCount ?? 0} reminded</p>
                </div>
                <AdminButton variant="ghost" onClick={() => act(s, "cancel")}>Cancel</AdminButton>
                <AdminButton onClick={() => act(s, "start")}><Radio size={15} /> Start now</AdminButton>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <p className="mb-3 text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Past lives</p>
        {data.past.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>Your lives appear here with viewers and gifts.</p> : (
          <ul className="divide-y" style={{ borderColor: "var(--a-border)" }}>
            {data.past.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-3 py-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-medium" style={{ color: "var(--a-fg)" }}>{s.title}</p>
                  <p className="text-xs" style={{ color: "var(--a-muted)" }}>{when(s.startedAt)} · {s.startedAt && s.endedAt ? clock((Date.parse(s.endedAt) - Date.parse(s.startedAt)) / 1000) : "-"}</p>
                </div>
                <span style={{ color: "var(--a-muted)" }}>{s.stats?.uniqueViewers ?? 0} viewers</span>
                <span style={{ color: "var(--a-muted)" }}>{s.likes} likes</span>
                <span className="font-semibold" style={{ color: "var(--a-fg)" }}>{inr(s.stats?.earningPaise ?? 0)}</span>
                <Link href={`/astrologer/live/${s.id}`}><AdminButton variant="outline"><BarChart3 size={14} /> Report</AdminButton></Link>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function useLiveRoom(first: LiveView) {
  const [live, setLive] = useState<LiveView>(first);
  const [events, setEvents] = useState<LiveEvent[]>([]);
  const [queue, setQueue] = useState<LiveQueueItem[]>([]);
  const [netDown, setNetDown] = useState(false);
  const [skew, setSkew] = useState(0);
  const kick = useRef<() => void>(() => undefined);

  const merge = useCallback((incoming: LiveEvent[]) => {
    if (!incoming.length) return;
    setEvents((cur) => {
      const m = new Map(cur.map((e) => [e.seq, e]));
      incoming.forEach((e) => m.set(e.seq, e));
      return [...m.values()].sort((a, b) => a.seq - b.seq).slice(-MAX_EVENTS);
    });
  }, []);

  useEffect(() => {
    let alive = true;
    let ctrl: AbortController | null = null;
    let wake: (() => void) | null = null;
    let after = 0, v = -1, backoff = 1000;
    kick.current = () => { ctrl?.abort(); wake?.(); };
    const sleep = (ms: number) => new Promise<void>((r) => { const t = setTimeout(r, ms); wake = () => { clearTimeout(t); r(); }; });
    void (async () => {
      while (alive) {
        ctrl = new AbortController();
        const r = await partnerApi.live.events(first.id, after, v, v !== -1, ctrl.signal);
        if (!alive) return;
        if (r.ok) {
          backoff = 1000;
          setNetDown(false);
          setSkew(Date.parse(r.data.live.serverNow) - Date.now());
          merge(r.data.events);
          after = Math.max(after, r.data.live.seq);
          v = r.data.live.version;
          setLive(r.data.live);
          setQueue(r.data.queue ?? []);
          if (r.data.live.status !== "live") return;
          continue;
        }
        if (ctrl.signal.aborted) continue;
        setNetDown(r.status === 0 || r.status >= 500);
        await sleep(backoff);
        backoff = Math.min(backoff * 2, 10_000);
      }
    })();
    return () => { alive = false; ctrl?.abort(); wake?.(); };
  }, [first.id, merge]);

  return { live, setLive, events, merge, queue, netDown, skew, refresh: useCallback(() => kick.current(), []) };
}

function LiveConsole({ first, onEnded }: { first: LiveView; onEnded: (s: LiveView) => void }) {
  const { toast } = useAdminToast();
  const room = useLiveRoom(first);
  const { live, events, queue } = room;
  const [now, setNow] = useState(0);
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<{ name: string } | null>(null);
  const [tpl, setTpl] = useState<LiveTemplates | null>(null);
  const [editTpl, setEditTpl] = useState(false);
  const [quickBusy, setQuickBusy] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  useOnMount(() => { void partnerApi.liveTools.templates().then((r) => { if (r.ok) setTpl(r.data.templates); }); });
  // Camera mode: comments shown right under the camera (remembered on this computer).
  const [camMode, setCamMode] = useState(false);
  useOnMount(() => setCamMode(loadCameraMode()));
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [blockTarget, setBlockTarget] = useState<{ seq: number; name: string } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const stick = useRef(true);

  useEffect(() => {
    const f = setTimeout(() => setNow(Date.now()), 0);
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => { clearTimeout(f); clearInterval(t); };
  }, []);
  useEffect(() => { const el = listRef.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [events.length]);

  // The live ended (time limit, disconnect, admin, another tab): show the summary.
  const endedRef = useRef(false);
  useEffect(() => {
    if (live.status !== "live" && !endedRef.current) { endedRef.current = true; onEnded(live); }
  }, [live, onEnded]);

  async function act(action: Parameters<typeof partnerApi.live.act>[1], body?: unknown, okMsg?: string) {
    const r = await partnerApi.live.act(live.id, action, body);
    if (!r.ok) { toast(r.message, "error"); return false; }
    room.setLive(r.data.live);
    room.refresh();
    if (okMsg) toast(okMsg, "success");
    return true;
  }

  /** Post as the astrologer. `pin` = pin it right after (ask-the-viewers prompts). */
  async function post(t: string, opts: { pin?: boolean; restore?: boolean } = {}): Promise<boolean> {
    stick.current = true;
    const r = await partnerApi.live.act<{ event: LiveEvent }>(live.id, "comment", { text: t.slice(0, 300), clientId: newClientId() });
    if (!r.ok) { toast(r.message, "error"); if (opts.restore) setText(t); return false; }
    room.merge([r.data.event]);
    if (opts.pin) await act("pin", { seq: r.data.event.seq });
    room.refresh();
    return true;
  }

  async function send() {
    let t = text.trim();
    if (!t) return;
    if (replyTo && !t.toLowerCase().startsWith(`@${replyTo.name.toLowerCase()}`)) t = `@${replyTo.name} ${t}`;
    setText("");
    if (await post(t, { restore: true })) setReplyTo(null);
  }

  /** Quick reply: {name} becomes the viewer you are replying to, or is dropped. */
  const fill = (tpl: string) => (replyTo ? tpl.replaceAll("{name}", replyTo.name) : tpl.replace(/\s*,?\s*\{name\}/g, "").replace(/\s+([.,!?])/g, "$1")).trim();
  async function quick(tpl: string) {
    if (quickBusy) return;
    setQuickBusy(true);
    const ok = await post(fill(tpl));
    setQuickBusy(false);
    if (ok) setReplyTo(null);
  }
  async function askViewers(tpl: string) {
    if (quickBusy) return;
    setQuickBusy(true);
    const ok = await post(fill(tpl), { pin: true });
    setQuickBusy(false);
    if (ok) toast("Posted and pinned", "success");
  }
  const serverNow = (now || Date.parse(live.serverNow) - room.skew) + room.skew;
  const elapsed = live.startedAt ? (serverNow - Date.parse(live.startedAt)) / 1000 : 0;
  const left = live.endsAt ? (Date.parse(live.endsAt) - serverNow) / 1000 : null;
  const hidden = new Set(live.hiddenSeqs);
  const shown = events.filter((e) => !hidden.has(e.seq));
  const recentJoins = shown.filter((e) => e.kind === "join").slice(-3).map((e) => e.name);
  const feed = shown.filter((e) => e.kind !== "join");
  const answering = live.answering;
  const waiting = queue.filter((q) => q.status === "waiting");
  const toggleCamMode = (on: boolean) => { setCamMode(on); saveCameraMode(on); };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="inline-flex items-center gap-1.5 rounded-md bg-rose-500 px-2.5 py-1 text-xs font-bold tracking-wide text-white"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-white" />LIVE</span>
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold" style={{ color: "var(--a-fg)" }}>{live.title}</h1>
        <span className="text-sm tabular-nums" style={{ color: "var(--a-muted)" }}>{clock(elapsed)}{left !== null && left < 15 * 60 ? ` · ends in ${clock(left)}` : ""}</span>
        <AdminButton variant={camMode ? "primary" : "outline"} onClick={() => toggleCamMode(!camMode)} title="Shows new comments right under your camera, so you look at viewers while reading">
          <Eye size={15} /> {camMode ? "Camera mode on" : "Camera mode"}
        </AdminButton>
        <AdminButton variant="danger" onClick={() => setConfirmEnd(true)}>End live</AdminButton>
      </div>

      {camMode && <CameraStrip answering={answering} feed={feed} onClose={() => toggleCamMode(false)} />}

      {room.netDown && <div className="flex items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900" role="status"><WifiOff size={16} /> Connection lost. Reconnecting… Keep this tab open, the live ends if you are away for 90 seconds.</div>}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-7">
        <Stat icon={Users} k="Watching" v={String(live.viewers)} />
        <Stat icon={Users} k="Total viewers" v={String(live.stats?.uniqueViewers ?? 0)} />
        <Stat icon={Heart} k="Likes" v={live.likes.toLocaleString("en-IN")} />
        <Stat icon={Gift} k="Gifts" v={`${live.giftCount} · ${inr(live.stats?.giftsPaise ?? 0)}`} />
        <Stat icon={Mic} k="Super Chats kept" v={`${live.stats?.superChatCount ?? 0} · ${inr(live.stats?.superChatPaise ?? 0)}`} />
        <Stat icon={IndianRupee} k="Your earning" v={inr(live.stats?.earningPaise ?? 0)} />
        <Stat icon={MessageSquare} k="Chat line from live" v={String(live.stats?.chatLeads ?? 0)} />
      </div>

      {/* minmax(0,1fr) + min-w-0: the quick-reply strip scrolls inside the card instead of widening the column. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <Card className="flex h-[min(68vh,620px)] min-w-0 flex-col p-0">
          <div className="flex items-center gap-2 border-b px-4 py-3 text-sm" style={{ borderColor: "var(--a-border)" }}>
            <MessageSquare size={15} /><span className="flex-1 font-medium" style={{ color: "var(--a-fg)" }}>Live comments</span>
            {recentJoins.length > 0 && <span className="truncate text-xs" style={{ color: "var(--a-muted)" }}>{recentJoins.join(", ")} joined</span>}
          </div>
          {live.pinned && (
            <div className="flex items-start gap-2 border-b px-4 py-2 text-sm" style={{ borderColor: "var(--a-border)", background: "var(--a-gold-soft)" }}>
              <Pin size={14} className="mt-0.5 shrink-0" />
              <p className="flex-1"><b>{live.pinned.name}:</b> {live.pinned.text}</p>
              <button onClick={() => act("pin", { seq: null })} className="text-xs font-semibold underline" aria-label="Unpin">Unpin</button>
            </div>
          )}
          <div ref={listRef} className="flex-1 space-y-1.5 overflow-y-auto px-4 py-3"
            onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80; }}>
            {feed.length === 0 && <p className="py-10 text-center text-sm" style={{ color: "var(--a-faint)" }}>Comments from viewers appear here.</p>}
            {feed.map((e) => e.kind === "system" ? (
              <p key={e.seq} className="py-1 text-center text-xs" style={{ color: "var(--a-faint)" }}>{e.text}</p>
            ) : e.kind === "superchat" ? (
              <div key={e.seq} className="rounded-lg border-2 px-3 py-2 text-sm" style={{ borderColor: "var(--a-gold)", background: "var(--a-gold-soft)" }}>
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-gold)" }}>Super Chat · it is at the top of your questions</p>
                <p><b>{e.name}:</b> {e.text}</p>
              </div>
            ) : e.kind === "gift" ? (
              <div key={e.seq} className="flex items-center gap-2 rounded-lg px-3 py-1.5 text-sm" style={{ background: "var(--a-gold-soft)" }}>
                <span className="text-lg">{e.gift?.emoji}</span>
                <p className="flex-1"><b>{e.name}</b> sent {e.gift?.name}{(e.gift?.count ?? 1) > 1 ? ` ×${e.gift?.count}` : ""} · ₹{(e.gift?.price ?? 0) * (e.gift?.count ?? 1)}</p>
              </div>
            ) : (
              <div key={e.seq} className="group flex items-start gap-2 rounded-lg px-2 py-1 hover:bg-black/[0.03]">
                <p className="flex-1 break-words text-sm" style={{ color: "var(--a-fg)" }}>
                  <b style={{ color: e.by === "astrologer" ? "var(--a-gold)" : "var(--a-fg)" }}>{e.by === "astrologer" ? "You" : e.name}</b> {e.text}
                </p>
                {e.by === "customer" && (
                  <span className="flex shrink-0 gap-1 opacity-60 group-hover:opacity-100">
                    <IconBtn label="Reply" onClick={() => { setReplyTo({ name: e.name }); inputRef.current?.focus(); }}><Reply size={13} /></IconBtn>
                    <IconBtn label="Pin" onClick={() => act("pin", { seq: e.seq })}><Pin size={13} /></IconBtn>
                    <IconBtn label="Hide" onClick={() => act("hide", { seq: e.seq }, "Comment hidden")}><EyeOff size={13} /></IconBtn>
                    <IconBtn label="Mute this viewer" onClick={() => act("mute", { seq: e.seq }, `${e.name} muted for this live`)}><VolumeX size={13} /></IconBtn>
                    <IconBtn label="Block for good" onClick={() => setBlockTarget({ seq: e.seq, name: e.name })}><Ban size={13} /></IconBtn>
                  </span>
                )}
              </div>
            ))}
          </div>
          {(tpl?.quickReplies.length ?? 0) > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto border-t px-3 pt-2" style={{ borderColor: "var(--a-border)" }} aria-label="Quick replies">
              <Zap size={13} className="shrink-0" style={{ color: "var(--a-gold)" }} />
              {tpl!.quickReplies.map((q) => (
                <button key={q} type="button" disabled={quickBusy} onClick={() => void quick(q)} title={`Send: ${fill(q)}`}
                  className="max-w-[220px] shrink-0 truncate rounded-full border px-2.5 py-1 text-xs hover:bg-black/[0.04] disabled:opacity-50" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}>
                  {fill(q)}
                </button>
              ))}
              <button type="button" onClick={() => setEditTpl(true)} className="shrink-0 rounded p-1 hover:bg-black/[0.06]" title="Edit quick replies" aria-label="Edit quick replies" style={{ color: "var(--a-muted)" }}><Pencil size={13} /></button>
            </div>
          )}
          {replyTo && (
            <div className="flex items-center gap-2 px-3 pt-2 text-xs" style={{ color: "var(--a-muted)" }}>
              <Reply size={12} /> Replying to <b style={{ color: "var(--a-fg)" }}>{replyTo.name}</b>. Quick replies use their name.
              <button type="button" onClick={() => setReplyTo(null)} className="underline">Cancel</button>
            </div>
          )}
          <div className="flex items-end gap-2 p-3">
            <AdminTextarea ref={inputRef} value={text} onChange={(e) => setText(e.target.value)} rows={2} maxLength={300} className="flex-1 resize-none"
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }}
              placeholder="Reply to everyone. Enter sends." aria-label="Your comment" />
            <AdminButton onClick={send} disabled={!text.trim()} aria-label="Send"><Send size={16} /></AdminButton>
          </div>
        </Card>

        <div className="space-y-4">
          {/* First thing on the right: without it viewers only see the photo. */}
          <CameraCard live={live} onLive={(l) => { room.setLive(l); room.refresh(); }} />
          <Card className="p-4">
            <p className="mb-2 flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--a-fg)" }}><Mic size={15} /> Questions <Badge tone={waiting.length ? "gold" : "muted"}>{waiting.length} waiting</Badge></p>
            {answering && (
              <div className="mb-3 rounded-lg border p-3 text-sm" style={{ borderColor: "var(--a-gold)", background: "var(--a-gold-soft)" }}>
                <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-gold)" }}>Now answering</p>
                <p className="mt-1">{(answering.paidPaise ?? 0) > 0 && <Badge tone="gold">Super Chat ₹{(answering.paidPaise ?? 0) / 100}</Badge>} <b>{answering.name}:</b> {answering.question}</p>
                <AdminButton className="mt-2" onClick={() => act("done", { queueId: answering.queueId })}><Check size={15} /> Done</AdminButton>
              </div>
            )}
            <p className="mb-2 text-[11px]" style={{ color: "var(--a-faint)" }}>Super Chats come first. Answer and press Done to keep it; Skip gives the money back to the viewer.</p>
            {waiting.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>{live.queueOpen ? "Viewers can ask from the app. Their questions line up here." : "Questions are closed."}</p> : (
              <ul className="max-h-72 space-y-2 overflow-y-auto">
                {waiting.map((q, i) => (
                  <li key={q.id} className="rounded-lg border p-2.5 text-sm" style={{ borderColor: q.paidPaise > 0 ? "var(--a-gold)" : "var(--a-border)", background: q.paidPaise > 0 ? "var(--a-gold-soft)" : undefined }}>
                    <p><span className="text-xs" style={{ color: "var(--a-muted)" }}>#{i + 1}</span> {q.paidPaise > 0 && <Badge tone="gold">Super Chat ₹{q.paidPaise / 100}</Badge>} <b>{q.name}:</b> {q.question}</p>
                    <div className="mt-2 flex gap-2">
                      <AdminButton onClick={() => act("answer", { queueId: q.id })}>Answer</AdminButton>
                      <AdminButton variant="ghost" onClick={() => act("skip", { queueId: q.id })}><SkipForward size={14} /> Skip</AdminButton>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card className="space-y-2 p-4">
            <p className="flex items-center justify-between text-sm font-semibold" style={{ color: "var(--a-fg)" }}>
              <span className="flex items-center gap-2"><MessageSquare size={15} /> Ask your viewers</span>
              <button type="button" onClick={() => setEditTpl(true)} className="rounded p-1 text-xs font-medium hover:bg-black/[0.06]" style={{ color: "var(--a-muted)" }}><Pencil size={13} className="mr-1 inline" />Edit</button>
            </p>
            <p className="text-[11px]" style={{ color: "var(--a-faint)" }}>One tap posts it and pins it on top, so viewers start talking.</p>
            {!tpl ? <p className="text-xs" style={{ color: "var(--a-faint)" }}>Loading…</p> : tpl.askTemplates.length === 0 ? <p className="text-xs" style={{ color: "var(--a-faint)" }}>No templates. Add some with Edit.</p> : (
              <ul className="space-y-1.5">
                {tpl.askTemplates.map((q) => (
                  <li key={q}>
                    <button type="button" disabled={quickBusy} onClick={() => void askViewers(q)}
                      className="w-full rounded-lg border px-3 py-2 text-left text-sm hover:bg-black/[0.03] disabled:opacity-50" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}>
                      {q}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
          <Card className="space-y-3 p-4">
            <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Controls</p>
            <Toggle checked={!live.commentsOff} onChange={(v) => void act("settings", { commentsOff: !v })} label="Viewer comments" />
            <Toggle checked={live.queueOpen} onChange={(v) => void act("settings", { queueOpen: v })} label="Accept questions" />
            <Field label="Slow mode">
              <AdminSelect value={String(live.slowSec)} onChange={(e) => void act("settings", { slowSec: Number(e.target.value) })} aria-label="Slow mode">
                {[0, 3, 5, 10, 30, 60].map((s) => <option key={s} value={s}>{s ? `One comment every ${s} s` : "Off"}</option>)}
              </AdminSelect>
            </Field>
            <p className="text-xs" style={{ color: "var(--a-muted)" }}>Phone numbers, emails and links are hidden automatically. Abusive comments and copy-paste spam are hidden by themselves. Muted viewers cannot comment or ask on this live. Blocked viewers cannot comment, ask, gift or chat with you again, on any live.</p>
            <p className="text-xs" style={{ color: "var(--a-muted)" }}>Viewers can join your 1-to-1 chat line from the live. The first one gets their turn when you end the live. <Link href="/astrologer/blocked" className="font-semibold underline">Blocked people</Link></p>
          </Card>
        </div>
      </div>

      {tpl && editTpl && <TemplatesEditor open value={tpl} onClose={() => setEditTpl(false)} onSaved={(v) => { setTpl(v); setEditTpl(false); }} />}
      <ConfirmDialog open={!!blockTarget} onClose={() => setBlockTarget(null)} danger confirmLabel="Block" title={`Block ${blockTarget?.name ?? "this viewer"}?`}
        message="They cannot comment, ask, send gifts or chat with you again, on this live and every future one. Their waiting question is removed and any Super Chat is refunded. You can unblock them later from Blocked people."
        onConfirm={async () => {
          const b = blockTarget;
          setBlockTarget(null);
          if (b) await act("block", { seq: b.seq }, `${b.name} blocked`);
        }} />
      <ConfirmDialog open={confirmEnd} onClose={() => setConfirmEnd(false)} danger confirmLabel="End live" title="End this live?"
        message="Viewers see that the live has ended. Waiting questions are closed. The first person in your chat line gets their turn."
        onConfirm={async () => {
          setConfirmEnd(false);
          const r = await partnerApi.live.act(live.id, "end");
          if (!r.ok) return toast(r.message, "error");
          room.setLive(r.data.live);
        }} />
    </div>
  );
}

/**
 * Camera / mic: publishes the browser camera + mic (or the mic only) to LiveKit,
 * then tells the server. Publishing is free; the copy for viewers (billed per
 * minute) runs only while someone watches when the admin set it so, and starts
 * by itself when the first viewer joins. Viewers are 5 to 10 seconds behind.
 * Closing the tab or ending the live stops it; the room closes 20 s after we leave.
 */
type LkRoom = import("livekit-client").Room;
type LkVideoTrack = import("livekit-client").LocalVideoTrack;
type BgProcessor = import("@livekit/track-processors").BackgroundProcessorWrapper;
type Mode = "video" | "audio";

const VIDEO_STATE: Record<NonNullable<LiveView["video"]>["state"], string> = {
  off: "",
  waiting: "You are on air. Nobody is watching yet, so nothing is sent (no cost). It starts by itself when a viewer joins.",
  starting: "Starting for your viewers…",
  live: "Viewers are getting your stream.",
  retrying: "Could not start for viewers. Trying again by itself…",
};

function CameraCard({ live, onLive }: { live: LiveView; onLive: (l: LiveView) => void }) {
  const { toast } = useAdminToast();
  const videoRef = useRef<HTMLVideoElement>(null);
  const roomRef = useRef<LkRoom | null>(null);
  const [state, setState] = useState<"off" | "connecting" | "on">("off");
  const [mode, setMode] = useState<Mode>("video");
  const [mic, setMic] = useState(true);
  const v = live.video;
  // Camera look (beauty + background), remembered on this computer.
  const [look, setLook] = useState<Look>(DEFAULT_LOOK);
  const lookRef = useRef<Look>(DEFAULT_LOOK);
  const [beautyOk, setBeautyOk] = useState(false);
  const [bgOk, setBgOk] = useState(false);
  const [bgBusy, setBgBusy] = useState(false);
  const camRef = useRef<LkVideoTrack | null>(null);
  const rawRef = useRef<MediaStreamTrack | null>(null);
  const beautyRef = useRef<BeautyTrack | null>(null);
  const bgRef = useRef<BgProcessor | null>(null);
  // Eye-contact coach: watches the raw camera (before effects) while the camera is on.
  const [rawTrack, setRawTrack] = useState<MediaStreamTrack | null>(null);
  const [coachOn, setCoachOn] = useState(true);
  useOnMount(() => setCoachOn(loadCoachOn()));
  const liveId = live.id;
  const sendCoach = useCallback((seen: number, looking: number) => {
    void partnerApi.live.act(liveId, "coach", { seen, looking }).catch(() => undefined);
  }, [liveId]);
  const coach = useEyeCoach(rawTrack, coachOn && state === "on" && mode === "video", sendCoach);
  useOnMount(() => {
    const l = loadLook();
    lookRef.current = l;
    setLook(l);
    setBeautyOk(supportsBeauty());
    void import("@livekit/track-processors").then((m) => setBgOk(m.supportsBackgroundProcessors())).catch(() => setBgOk(false));
  });

  /** Stop the camera, its touch-up and its background effect. */
  const releaseCamera = useCallback(() => {
    void camRef.current?.stopProcessor().catch(() => undefined);
    camRef.current?.stop();
    beautyRef.current?.stop();
    rawRef.current?.stop();
    camRef.current = null; beautyRef.current = null; rawRef.current = null; bgRef.current = null;
    setRawTrack(null);
  }, []);

  // Leave the room when the console unmounts (tab closed, live ended).
  useEffect(() => () => { void roomRef.current?.disconnect(); roomRef.current = null; releaseCamera(); }, [releaseCamera]);

  // Camera and mic choice (an AI camera like NVIDIA Broadcast can fix eye contact).
  const devRef = useRef<DeviceChoice>({ cam: null, mic: null });
  const [dev, setDev] = useState<DeviceChoice>({ cam: null, mic: null });
  const [devices, setDevices] = useState<{ cams: MediaDeviceInfo[]; mics: MediaDeviceInfo[] }>({ cams: [], mics: [] });
  const [switching, setSwitching] = useState(false);
  const orientationRef = useRef<"portrait" | "landscape">("landscape");
  const refreshDevices = useCallback(async () => setDevices(await listDevices()), []);
  useOnMount(() => {
    const d = loadDevices();
    devRef.current = d;
    setDev(d);
    void refreshDevices();
  });
  // A camera or mic plugged in or out shows up in the lists at once.
  useEffect(() => {
    const md = navigator.mediaDevices;
    if (!md?.addEventListener) return;
    const on = () => void refreshDevices();
    md.addEventListener("devicechange", on);
    return () => md.removeEventListener("devicechange", on);
  }, [refreshDevices]);

  async function chooseCamera(id: string) {
    const next = { ...devRef.current, cam: id || null };
    devRef.current = next; setDev(next); saveDevices(next);
    const cam = camRef.current;
    if (state !== "on" || mode !== "video" || !cam) return;
    setSwitching(true);
    try {
      const raw = await openCamera(next.cam);
      const bt = beautyOk ? beautyTrack(raw, paramsOf(lookRef.current)) : null;
      // The background effect is set up again on the new camera.
      if (bgRef.current) { await cam.stopProcessor().catch(() => undefined); bgRef.current = null; }
      await cam.replaceTrack(bt?.track ?? raw, true);
      beautyRef.current?.stop();
      rawRef.current?.stop();
      beautyRef.current = bt; rawRef.current = raw; setRawTrack(raw);
      await applyBackground(lookRef.current.background, false);
      const s = raw.getSettings();
      const orientation = s.width && s.height && s.height > s.width ? "portrait" : "landscape";
      if (orientation !== orientationRef.current) {
        orientationRef.current = orientation;
        const r = await partnerApi.live.act(live.id, "video-on", { kind: "video", orientation });
        if (r.ok) onLive(r.data.live);
      }
      toast("Camera changed.", "success");
    } catch {
      toast("Could not switch to that camera. Check it is not used by another app.", "error");
    } finally {
      setSwitching(false);
    }
  }

  async function chooseMic(id: string) {
    const next = { ...devRef.current, mic: id || null };
    devRef.current = next; setDev(next); saveDevices(next);
    const room = roomRef.current;
    if (!room || state !== "on") return;
    const ok = await room.switchActiveDevice("audioinput", id || "default").catch(() => false);
    toast(ok ? "Microphone changed." : "Could not switch to that microphone.", ok ? "success" : "error");
  }

  function updateLook(next: Look) {
    lookRef.current = next;
    setLook(next);
    saveLook(next);
    beautyRef.current?.set(paramsOf(next));
  }

  /** Blur or picture behind the person. Turns itself off (with a message) if the device cannot do it. */
  async function applyBackground(choice: BackgroundChoice, announce = true) {
    const cam = camRef.current;
    if (!cam) return;
    setBgBusy(true);
    try {
      if (choice.id === "none") {
        if (bgRef.current) { await cam.stopProcessor(); bgRef.current = null; }
        return;
      }
      const { BackgroundProcessor, supportsBackgroundProcessors } = await import("@livekit/track-processors");
      if (!supportsBackgroundProcessors()) { if (announce) toast("This browser cannot change the background. Use Chrome or Edge.", "error"); return; }
      const opts = choice.id === "img"
        ? { mode: "virtual-background" as const, imagePath: backgroundImage(choice.key) }
        : { mode: "background-blur" as const, blurRadius: choice.id === "blur-strong" ? 24 : 10 };
      if (bgRef.current) await bgRef.current.switchTo(opts);
      else { const p = BackgroundProcessor(opts); await cam.setProcessor(p); bgRef.current = p; }
    } catch {
      if (announce) toast("Could not change the background on this computer.", "error");
      await cam.stopProcessor().catch(() => undefined);
      bgRef.current = null;
      updateLook({ ...lookRef.current, background: { id: "none" } });
    } finally {
      setBgBusy(false);
    }
  }

  async function start(m: Mode) {
    if (state !== "off") return;
    setState("connecting");
    setMode(m);
    try {
      const t = await partnerApi.live.act<{ url: string; token: string }>(live.id, "video-token");
      if (!t.ok) { toast(t.message, "error"); setState("off"); return; }
      const { AudioPresets, LocalVideoTrack, Room, RoomEvent, Track, VideoPresets } = await import("livekit-client");
      // HD camera, sent in three sizes (simulcast): each real-time viewer gets the
      // best one their network can take, and layers nobody watches are paused (dynacast).
      const room = new Room({
        adaptiveStream: false,
        dynacast: true,
        videoCaptureDefaults: { resolution: VideoPresets.h720.resolution },
        audioCaptureDefaults: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        publishDefaults: {
          simulcast: true,
          videoEncoding: { maxBitrate: 2_500_000, maxFramerate: 30 },
          videoSimulcastLayers: [VideoPresets.h360, VideoPresets.h540],
          audioPreset: AudioPresets.music,
          dtx: false,
          red: true,
          degradationPreference: "maintain-framerate",
        },
      });
      room.on(RoomEvent.Disconnected, () => { roomRef.current = null; setState("off"); });
      await room.connect(t.data.url, t.data.token);
      roomRef.current = room;
      let orientation: "portrait" | "landscape" = "landscape";
      if (m === "video") {
        const raw = await openCamera(devRef.current.cam);
        // The viewers' picture follows the camera: a phone held upright gives a portrait stream.
        const set = raw.getSettings();
        if (set.width && set.height && set.height > set.width) orientation = "portrait";
        // Beauty touch-up runs on the frames before publishing, so viewers see the preview.
        const bt = beautyOk ? beautyTrack(raw, paramsOf(lookRef.current)) : null;
        beautyRef.current = bt;
        rawRef.current = raw;
        setRawTrack(raw);
        const cam = new LocalVideoTrack(bt?.track ?? raw, undefined, true);
        camRef.current = cam;
        await room.localParticipant.publishTrack(cam, { source: Track.Source.Camera, name: "camera" });
        if (videoRef.current) cam.attach(videoRef.current);
        await applyBackground(lookRef.current.background, false);
      }
      try {
        await room.localParticipant.setMicrophoneEnabled(true, devRef.current.mic ? { deviceId: devRef.current.mic } : undefined);
      } catch (e) {
        // The saved mic is gone: use the default one.
        if (!devRef.current.mic || (e instanceof Error && /NotAllowed|Permission/i.test(e.name))) throw e;
        await room.localParticipant.setMicrophoneEnabled(true);
      }
      orientationRef.current = orientation;
      void refreshDevices();
      const on = await partnerApi.live.act(live.id, "video-on", { kind: m, orientation });
      if (!on.ok) { toast(on.message, "error"); await room.disconnect(); setState("off"); return; }
      onLive(on.data.live);
      setMic(true);
      setState("on");
      toast(m === "audio" ? "You are live on audio." : "Camera is on.", "success");
    } catch (e) {
      const msg = e instanceof Error && /Permission|NotAllowed/i.test(e.name + e.message)
        ? (m === "audio" ? "Allow the microphone in the browser, then try again." : "Allow camera and microphone in the browser, then try again.")
        : m === "audio" ? "Could not start the microphone. Check it is not used by another app." : "Could not start the camera. Check it is not used by another app.";
      toast(msg, "error");
      await roomRef.current?.disconnect();
      roomRef.current = null;
      releaseCamera();
      setState("off");
    }
  }

  async function stop() {
    await roomRef.current?.disconnect();
    roomRef.current = null;
    releaseCamera();
    setState("off");
    const r = await partnerApi.live.act(live.id, "video-off");
    if (r.ok) onLive(r.data.live);
  }

  async function toggleMic() {
    const room = roomRef.current;
    if (!room) return;
    await room.localParticipant.setMicrophoneEnabled(!mic);
    setMic(!mic);
  }

  if (!live.videoAvailable) {
    return (
      <Card className="p-4">
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>
          Live video is not available right now, so viewers see your photo with this chat. Keep this tab open: if the panel is closed for 90 seconds the live ends by itself.
        </p>
      </Card>
    );
  }
  const audio = state !== "off" ? mode === "audio" : v?.kind === "audio";
  // Off: a small, clear call to action instead of an empty black box.
  if (state === "off") {
    return (
      <Card className="space-y-3 border-2 p-4" style={{ borderColor: "var(--a-gold)", background: "var(--a-gold-soft)" }}>
        <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--a-fg)" }}><VideoOff size={15} /> Camera is off
          {v?.on && <Badge tone="gold">On in another tab</Badge>}
        </p>
        <p className="text-xs" style={{ color: "var(--a-fg)" }}>Viewers see only your photo. Turn on the camera so they can see and hear you.</p>
        <div className="flex flex-wrap gap-2">
          <AdminButton onClick={() => void start("video")}><Video size={15} /> Turn on camera</AdminButton>
          {v?.audioOnlyAllowed && <AdminButton variant="outline" onClick={() => void start("audio")}><Mic size={15} /> Audio only</AdminButton>}
        </div>
        <DevicePicker devices={devices} value={dev} busy={false} audioOnly={false} onCamera={(id) => void chooseCamera(id)} onMic={(id) => void chooseMic(id)} />
      </Card>
    );
  }
  return (
    <Card className="space-y-3 p-4">
      <p className="flex items-center gap-2 text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{audio ? <Mic size={15} /> : <Video size={15} />} {audio ? "Audio live" : "Camera"}
        {state === "on" && <Badge tone={v?.state === "live" ? "rose" : "muted"}>{v?.state === "live" ? "Viewers watching" : "On air"}</Badge>}
      </p>
      <div className="relative aspect-[3/4] w-full overflow-hidden rounded-lg bg-black">
        <video ref={videoRef} autoPlay muted playsInline className={`h-full w-full -scale-x-100 object-cover ${state === "on" && mode === "video" ? "" : "hidden"}`} />
        {!(state === "on" && mode === "video") && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center text-xs text-white/80">
            {state === "on" ? <><Mic size={28} className={mic ? "animate-pulse" : "opacity-40"} />{mic ? "Viewers hear you. They see your photo." : "Mic is muted."}</>
              : state === "connecting" ? (mode === "audio" ? "Starting microphone…" : "Starting camera…")
              : "Off. Viewers see your photo."}
          </div>
        )}
        {state === "on" && mode === "video" && coachOn && !coach.unavailable && (
          <>
            {coach.pct !== null && (
              <span className="absolute left-2 top-2 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold text-white"
                style={{ background: coach.pct >= 70 ? "rgba(35,132,90,0.85)" : coach.pct >= 45 ? "rgba(185,131,26,0.9)" : "rgba(190,40,70,0.85)" }}
                title="Eye contact in the last minute">
                <Eye size={11} /> {coach.pct}%
              </span>
            )}
            {coach.noFace && <span className="absolute inset-x-2 bottom-2 rounded-md bg-black/70 px-2 py-1 text-center text-[11px] text-white">We cannot see your face clearly. Face the light and the camera.</span>}
          </>
        )}
      </div>
      {/* Gentle reminder at the top of the screen, right under the camera, where the eyes should go. */}
      {state === "on" && mode === "video" && coachOn && coach.nudge && (
        <div className="pointer-events-none fixed inset-x-0 top-24 z-[71] flex justify-center px-3" role="status" aria-live="polite">
          <div className="flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold text-white shadow-xl" style={{ background: "rgba(84,27,145,0.92)" }}>
            <Eye size={16} /> Look at the camera, viewers feel you are talking to them
          </div>
        </div>
      )}
      {state === "on" && mode === "video" && (
        <label className="flex items-center gap-2 text-[11px]" style={{ color: "var(--a-muted)" }}>
          <input type="checkbox" checked={coachOn} onChange={(e) => { setCoachOn(e.target.checked); saveCoachOn(e.target.checked); }} />
          Eye-contact coach (score and gentle reminders, only you see them)
          {coach.unavailable && <span style={{ color: "var(--a-faint)" }}>· not available in this browser</span>}
        </label>
      )}
      {state === "on" && v && v.state !== "off" && <p className="text-xs" style={{ color: v.state === "retrying" ? "var(--a-danger, #b91c1c)" : "var(--a-muted)" }} role="status">{VIDEO_STATE[v.state]}</p>}
      {state === "on" && (
        <DevicePicker devices={devices} value={dev} busy={switching} audioOnly={mode === "audio"} onCamera={(id) => void chooseCamera(id)} onMic={(id) => void chooseMic(id)} />
      )}
      {state === "on" && mode === "video" && (
        <LookControls look={look} beautyOk={beautyOk} bgOk={bgOk} bgBusy={bgBusy}
          onLook={updateLook}
          onBackground={(b) => { updateLook({ ...lookRef.current, background: b }); void applyBackground(b); }} />
      )}
      {state === "on" ? (
        <div className="flex flex-wrap gap-2">
          <AdminButton variant="outline" onClick={toggleMic}>{mic ? <><Mic size={15} /> Mute mic</> : <><MicOff size={15} /> Unmute</>}</AdminButton>
          <AdminButton variant="danger" onClick={stop}>{mode === "audio" ? <><MicOff size={15} /> Stop audio</> : <><VideoOff size={15} /> Camera off</>}</AdminButton>
        </div>
      ) : (
        <div className="flex flex-wrap gap-2">
          <AdminButton onClick={() => void start("video")} loading={state === "connecting" && mode === "video"} disabled={state === "connecting"}><Video size={15} /> Turn on camera</AdminButton>
          {v?.audioOnlyAllowed && <AdminButton variant="outline" onClick={() => void start("audio")} loading={state === "connecting" && mode === "audio"} disabled={state === "connecting"}><Mic size={15} /> Audio only</AdminButton>}
        </div>
      )}
      <p className="text-[11px]" style={{ color: "var(--a-faint)" }}>
        In the new app, viewers see and hear you within a second. Older app versions are 5 to 10 seconds late. Keep this tab open while live.
        {v && v.minutes > 0 ? ` Sent to viewers so far: ${v.minutes} min.` : ""}
      </p>
    </Card>
  );
}

/**
 * Camera mode: the question being answered and the newest comments in a slim
 * strip at the very top of the screen, right under the laptop camera. Reading
 * there keeps the eyes close to the lens, so viewers feel looked at (like a
 * teleprompter). Large text, a few lines only, never blocks a click below it.
 */
function CameraStrip({ answering, feed, onClose }: { answering: LiveView["answering"]; feed: LiveEvent[]; onClose: () => void }) {
  const recent = feed.filter((e) => e.by === "customer" && (e.kind === "comment" || e.kind === "superchat" || e.kind === "gift")).slice(-3);
  return (
    <div className="pointer-events-none fixed inset-x-0 top-1 z-[70] flex justify-center px-3" role="region" aria-label="Camera mode: comments near the camera">
      <div className="pointer-events-auto w-[min(720px,96vw)] rounded-2xl px-4 py-2.5 text-white shadow-2xl" style={{ background: "rgba(18,6,31,0.88)", backdropFilter: "blur(6px)" }}>
        <div className="mb-1 flex items-center gap-2 text-[11px] uppercase tracking-wider text-white/60">
          <span className="h-1.5 w-1.5 rounded-full bg-rose-400" /> Look here · camera is just above
          <button type="button" onClick={onClose} className="pointer-events-auto ml-auto rounded p-1 text-white/70 hover:bg-white/10" aria-label="Turn off camera mode"><X size={14} /></button>
        </div>
        {answering && (
          <p className="mb-1 line-clamp-2 text-base font-semibold" style={{ color: "#F2D18A" }}>
            Answering {answering.name}: <span className="font-normal text-white">{answering.question}</span>
          </p>
        )}
        {recent.length === 0 && !answering ? (
          <p className="text-sm text-white/60">New comments show here, close to your camera.</p>
        ) : (
          <ul className="space-y-0.5">
            {recent.map((e) => (
              <li key={e.seq} className="truncate text-[15px] leading-snug">
                <b style={{ color: e.kind === "comment" ? "#FFFFFF" : "#F2D18A" }}>{e.name}</b>{" "}
                {e.kind === "gift" ? <span className="text-white/80">sent {e.gift?.emoji} {e.gift?.name}</span> : <span className="text-white/90">{e.text}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

/** Camera and microphone pickers, with the eye-contact tip. */
function DevicePicker({ devices, value, busy, audioOnly, onCamera, onMic }: {
  devices: { cams: MediaDeviceInfo[]; mics: MediaDeviceInfo[] }; value: DeviceChoice; busy: boolean; audioOnly: boolean;
  onCamera: (id: string) => void; onMic: (id: string) => void;
}) {
  const name = (d: MediaDeviceInfo, i: number, kind: string) => d.label || `${kind} ${i + 1}`;
  const aiCam = devices.cams.find((d) => isEyeContactCamera(d.label));
  const usingAi = !!aiCam && value.cam === aiCam.deviceId;
  return (
    <div className="space-y-2">
      <div className="grid gap-2 sm:grid-cols-2">
        {!audioOnly && (
          <label className="grid gap-1 text-[11px]" style={{ color: "var(--a-muted)" }}>Camera
            <AdminSelect value={value.cam ?? ""} disabled={busy} onChange={(e) => onCamera(e.target.value)} aria-label="Camera">
              <option value="">Default camera</option>
              {devices.cams.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{name(d, i, "Camera")}{isEyeContactCamera(d.label) ? " (AI)" : ""}</option>)}
            </AdminSelect>
          </label>
        )}
        <label className="grid gap-1 text-[11px]" style={{ color: "var(--a-muted)" }}>Microphone
          <AdminSelect value={value.mic ?? ""} onChange={(e) => onMic(e.target.value)} aria-label="Microphone">
            <option value="">Default microphone</option>
            {devices.mics.map((d, i) => <option key={d.deviceId} value={d.deviceId}>{name(d, i, "Microphone")}</option>)}
          </AdminSelect>
        </label>
      </div>
      {!audioOnly && (
        <p className="flex items-start gap-1.5 text-[11px]" style={{ color: "var(--a-faint)" }}>
          <Eye size={12} className="mt-0.5 shrink-0" />
          {aiCam && !usingAi
            ? <>Your computer has an AI camera ({aiCam.label}). Choose it above and turn on Eye Contact in its app, so you look at viewers even while reading.</>
            : usingAi
              ? <>AI camera in use. Keep Eye Contact on in its app.</>
              : <>Tip: viewers feel you look at them when you look at the camera. Turn on Camera mode to read comments right under the camera. On Windows laptops with Studio Effects, turn on Eye contact in Settings, Cameras.</>}
        </p>
      )}
    </div>
  );
}

/** Beauty looks, fine-tune sliders and backgrounds. Changes show at once, for viewers too. */
function LookControls({ look, beautyOk, bgOk, bgBusy, onLook, onBackground }: {
  look: Look; beautyOk: boolean; bgOk: boolean; bgBusy: boolean;
  onLook: (l: Look) => void; onBackground: (b: BackgroundChoice) => void;
}) {
  const p = paramsOf(look);
  const chip = (on: boolean) => `shrink-0 rounded-full border px-3 py-1 text-xs font-medium transition ${on ? "text-white" : "hover:bg-black/[0.04]"}`;
  const chipStyle = (on: boolean) => (on ? { background: "var(--a-gold)", borderColor: "var(--a-gold)" } : { borderColor: "var(--a-border)", color: "var(--a-fg)" });
  const tune = (patch: Partial<typeof p>) => onLook({ ...look, beauty: "custom", custom: { ...p, ...patch } });
  const bgOn = (b: BackgroundChoice) => look.background.id === b.id && (b.id !== "img" || (look.background.id === "img" && look.background.key === b.key));
  const BGS: { b: BackgroundChoice; label: string; swatch?: string }[] = [
    { b: { id: "none" }, label: "None" },
    { b: { id: "blur" }, label: "Blur" },
    { b: { id: "blur-strong" }, label: "Strong blur" },
    ...BACKGROUND_IMAGES.map((x) => ({ b: { id: "img" as const, key: x.key }, label: x.label, swatch: `linear-gradient(135deg, ${x.colors[0]}, ${x.colors[1]}, ${x.colors[2]})` })),
  ];
  return (
    <div className="space-y-3 rounded-lg border p-3" style={{ borderColor: "var(--a-border)" }}>
      <div>
        <p className="mb-1.5 flex items-center gap-1.5 text-xs font-semibold" style={{ color: "var(--a-fg)" }}><Sparkles size={13} /> Beauty</p>
        {beautyOk ? (
          <>
            <div className="flex flex-wrap gap-1.5">
              {BEAUTY_PRESETS.map((b) => (
                <button key={b.id} type="button" onClick={() => onLook({ ...look, beauty: b.id, custom: null })} className={chip(look.beauty === b.id)} style={chipStyle(look.beauty === b.id)}>{b.label}</button>
              ))}
              {look.beauty === "custom" && <span className={chip(true)} style={chipStyle(true)}>Custom</span>}
            </div>
            <div className="mt-2 grid gap-2">
              <Slider label="Soft skin" value={Math.round(p.smooth * 100)} min={0} max={100} onChange={(n) => tune({ smooth: n / 100 })} />
              <Slider label="Light" value={Math.round((p.brightness - 1) * 100)} min={-10} max={30} onChange={(n) => tune({ brightness: 1 + n / 100 })} />
              <Slider label="Warmth" value={Math.round(p.warmth * 100)} min={0} max={30} onChange={(n) => tune({ warmth: n / 100 })} />
              <Slider label="Colour" value={Math.round((p.saturate - 1) * 100)} min={-20} max={40} onChange={(n) => tune({ saturate: 1 + n / 100 })} />
            </div>
          </>
        ) : <p className="text-[11px]" style={{ color: "var(--a-faint)" }}>Beauty needs Chrome or Edge on a computer.</p>}
      </div>
      <div>
        <p className="mb-1.5 text-xs font-semibold" style={{ color: "var(--a-fg)" }}>Background {bgBusy && <span className="font-normal" style={{ color: "var(--a-faint)" }}>· applying…</span>}</p>
        {bgOk ? (
          <div className="flex flex-wrap gap-1.5">
            {BGS.map(({ b, label, swatch }) => (
              <button key={label} type="button" disabled={bgBusy} onClick={() => onBackground(b)} className={`${chip(bgOn(b))} inline-flex items-center gap-1.5 disabled:opacity-60`} style={chipStyle(bgOn(b))}>
                {swatch && <span className="inline-block h-3 w-3 rounded-full border border-white/50" style={{ background: swatch }} />}{label}
              </button>
            ))}
          </div>
        ) : <p className="text-[11px]" style={{ color: "var(--a-faint)" }}>This browser cannot change the background. Use Chrome or Edge.</p>}
        <p className="mt-1.5 text-[11px]" style={{ color: "var(--a-faint)" }}>Sit in good light facing a window or lamp: it looks better than any filter. Effects use your computer; if the video stutters, choose None.</p>
      </div>
    </div>
  );
}

function Slider({ label, value, min, max, onChange }: { label: string; value: number; min: number; max: number; onChange: (n: number) => void }) {
  return (
    <label className="grid grid-cols-[72px_1fr_32px] items-center gap-2 text-[11px]" style={{ color: "var(--a-muted)" }}>
      {label}
      <input type="range" min={min} max={max} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full accent-[var(--a-gold)]" aria-label={label} />
      <span className="text-right tabular-nums">{value}</span>
    </label>
  );
}

function IconBtn({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return <button onClick={onClick} title={label} aria-label={label} className="rounded p-1 hover:bg-black/[0.06]" style={{ color: "var(--a-muted)" }}>{children}</button>;
}

function Stat({ icon: Icon, k, v }: { icon: typeof Users; k: string; v: string }) {
  return (
    <Card className="p-3">
      <p className="flex items-center gap-1.5 text-xs" style={{ color: "var(--a-muted)" }}><Icon size={13} /> {k}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums" style={{ color: "var(--a-fg)" }}>{v}</p>
    </Card>
  );
}

function EndedSummary({ s, onDone }: { s: LiveView; onDone: () => void }) {
  return (
    <div className="space-y-6">
      <PageHeader title="Live ended" subtitle={s.endText ?? "Here is how your live did."}
        action={<div className="flex gap-2">
          <Link href="/astrologer/requests"><AdminButton variant="outline">Chat requests</AdminButton></Link>
          <AdminButton onClick={onDone}><X size={15} /> Close</AdminButton>
        </div>} />
      <LiveReportCard liveId={s.id} />
    </div>
  );
}

/** Edit quick replies and ask templates. One per line; up to 12 each. Saved to the account, so they show on every device. */
function TemplatesEditor({ open, value, onClose, onSaved }: { open: boolean; value: LiveTemplates; onClose: () => void; onSaved: (v: LiveTemplates) => void }) {
  const { toast } = useAdminToast();
  const [qr, setQr] = useState(() => value.quickReplies.join("\n"));
  const [at, setAt] = useState(() => value.askTemplates.join("\n"));
  const [busy, setBusy] = useState(false);
  const lines = (s: string) => s.split("\n").map((x) => x.trim()).filter((x) => x.length >= 2);
  const tooMany = lines(qr).length > 12 || lines(at).length > 12;
  const tooLong = [...lines(qr), ...lines(at)].some((x) => x.length > 200);

  async function save(data: { quickReplies?: string[] | null; askTemplates?: string[] | null }, msg: string) {
    setBusy(true);
    const r = await partnerApi.liveTools.saveTemplates(data);
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setQr(r.data.templates.quickReplies.join("\n"));
    setAt(r.data.templates.askTemplates.join("\n"));
    toast(msg, "success");
    onSaved(r.data.templates);
  }

  return (
    <Modal open={open} onClose={onClose} title="Quick replies and templates" subtitle="One per line. Up to 12 each, 200 characters each." size="lg">
      <div className="space-y-4">
        <Field label="Quick replies" hint={`${lines(qr).length}/12 · one tap sends it · {name} = the viewer you reply to${value.custom.quickReplies ? "" : " · showing the default list"}`}>
          <AdminTextarea value={qr} onChange={(e) => setQr(e.target.value)} rows={6} maxLength={4000} aria-label="Quick replies" />
        </Field>
        <Field label="Ask your viewers" hint={`${lines(at).length}/12 · one tap posts and pins it${value.custom.askTemplates ? "" : " · showing the default list"}`}>
          <AdminTextarea value={at} onChange={(e) => setAt(e.target.value)} rows={5} maxLength={4000} aria-label="Ask templates" />
        </Field>
        {(tooMany || tooLong) && <p className="text-xs text-rose-600">{tooMany ? "Keep up to 12 lines in each list." : "Keep each line under 200 characters."}</p>}
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Phone numbers, emails and links are hidden automatically, same as comments.</p>
        <div className="flex flex-wrap justify-end gap-2">
          <AdminButton variant="ghost" disabled={busy} onClick={() => save({ quickReplies: null, askTemplates: null }, "Back to the default lists")}>Use defaults</AdminButton>
          <AdminButton variant="outline" onClick={onClose}>Cancel</AdminButton>
          <AdminButton loading={busy} disabled={tooMany || tooLong} onClick={() => save({ quickReplies: lines(qr), askTemplates: lines(at) }, "Saved")}>Save</AdminButton>
        </div>
      </div>
    </Modal>
  );
}
