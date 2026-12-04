"use client";
/**
 * Booked appointments for the astrologer: today and upcoming bookings with
 * the customer's question and birth details, a waiting room ("Join" from a
 * few minutes before; the session opens when the customer is in too), cancel
 * with a reason (the customer gets a full refund), a private note, and past
 * bookings with what each paid. Refreshes itself every 20 seconds.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { CalendarClock, MessageSquare, Phone, RefreshCw, Video } from "lucide-react";
import { AdminButton, AdminTextarea, Badge, Card, Drawer, Field, PageHeader, StatsSkeleton, Tabs, useAdminToast } from "@/app/admin/_components";
import { partnerApi } from "@/lib/astrologer-api";
import type { AppointmentView } from "@/modules/appointments/appointment.service";

type Scope = "upcoming" | "past";
const ICON = { chat: MessageSquare, call: Phone, video: Video } as const;
const CH = { chat: "Chat", call: "Voice call", video: "Video call" } as const;
const STATUS: Record<string, { label: string; tone: "green" | "gold" | "muted" | "rose" | "blue" | "royal" }> = {
  confirmed: { label: "Booked", tone: "blue" }, live: { label: "On now", tone: "green" }, completed: { label: "Done", tone: "green" },
  cancelled: { label: "Cancelled", tone: "muted" }, no_show_customer: { label: "Customer did not join", tone: "gold" }, no_show_astrologer: { label: "Missed", tone: "rose" },
};
const rs = (p: number) => `₹${(p / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { weekday: "long", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
const time = (iso: string) => new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" });
function untilText(iso: string, now: number) {
  const m = Math.round((Date.parse(iso) - now) / 60_000);
  if (m <= 0) return "now";
  if (m < 60) return `in ${m} min`;
  if (m < 1440) return `in ${Math.floor(m / 60)} h ${m % 60} min`;
  return `in ${Math.round(m / 1440)} days`;
}

export default function AppointmentsPage() {
  const router = useRouter();
  const { toast } = useAdminToast();
  const [scope, setScope] = useState<Scope>("upcoming");
  const [items, setItems] = useState<AppointmentView[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [summary, setSummary] = useState<{ upcoming: number; completed: number; noShow: number; cancelled: number; earned: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<AppointmentView | null>(null);
  const [note, setNote] = useState("");
  const [cancelling, setCancelling] = useState<AppointmentView | null>(null);
  const [reason, setReason] = useState("");
  const [waiting, setWaiting] = useState<AppointmentView | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await partnerApi.appointments.list(scope, before);
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setItems((cur) => (before && cur ? [...cur, ...r.data.items] : r.data.items));
    setNext(r.data.nextBefore);
    setSummary(r.data.summary);
  }, [scope, toast]);
  useEffect(() => { const x = setTimeout(() => { void load(); }, 0); return () => clearTimeout(x); }, [load]);
  useEffect(() => {
    if (scope !== "upcoming") return;
    const t = setInterval(() => { setNow(Date.now()); void load(); }, 20_000);
    return () => clearInterval(t);
  }, [scope, load]);

  // Waiting room: ask the server every 4 s; it opens the session when the customer is in too.
  const stop = useRef(false);
  useEffect(() => {
    if (!waiting) return;
    stop.current = false;
    let t: ReturnType<typeof setTimeout>;
    const tick = async () => {
      const r = await partnerApi.appointments.join(waiting.id);
      if (stop.current) return;
      if (!r.ok) { toast(r.message, "error"); setWaiting(null); return; }
      const a = r.data.appointment;
      if (a.join.sessionId) { setWaiting(null); router.push("/astrologer/session"); return; }
      if (a.status !== "confirmed" && a.status !== "live") { setWaiting(null); void load(); toast(STATUS[a.status]?.label ?? "This booking ended", "info"); return; }
      setWaiting(a);
      t = setTimeout(() => { void tick(); }, 4000);
    };
    void tick();
    return () => { stop.current = true; clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting?.id]);

  const doCancel = async () => {
    if (!cancelling) return;
    const r = await partnerApi.appointments.cancel(cancelling.id, reason.trim());
    if (!r.ok) return toast(r.message, "error");
    toast("Booking cancelled. The customer got a full refund.", "success");
    setCancelling(null); setReason(""); setOpen(null);
    void load();
  };
  const saveNote = async () => {
    if (!open) return;
    const r = await partnerApi.appointments.note(open.id, note);
    if (!r.ok) return toast(r.message, "error");
    toast("Note saved", "success");
    setItems((cur) => cur?.map((x) => (x.id === open.id ? { ...x, note } : x)) ?? null);
  };

  const groups = (items ?? []).reduce<{ day: string; rows: AppointmentView[] }[]>((acc, a) => {
    const d = day(a.startAt);
    const g = acc.find((x) => x.day === d);
    if (g) g.rows.push(a); else acc.push({ day: d, rows: [a] });
    return acc;
  }, []);

  return (
    <div className="space-y-6">
      <PageHeader title="Appointments" subtitle="Booked sessions, paid in advance. Times are in IST." action={<div className="flex gap-2"><Link href="/astrologer/schedule"><AdminButton variant="outline">Booking settings</AdminButton></Link><AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton></div>} />
      {summary && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {[["Upcoming", String(summary.upcoming)], ["Done (30 days)", String(summary.completed)], ["Customer did not join", String(summary.noShow)], ["Cancelled", String(summary.cancelled)], ["Paid without a talk", rs(summary.earned)]].map(([k, v]) => (
            <Card key={k} className="p-4"><p className="text-xs" style={{ color: "var(--a-muted)" }}>{k}</p><p className="mt-1 text-2xl font-semibold" style={{ color: "var(--a-fg)" }}>{v}</p></Card>
          ))}
        </div>
      )}
      <Tabs<Scope> value={scope} onChange={(v) => { setItems(null); setScope(v); }} tabs={[{ value: "upcoming", label: "Upcoming" }, { value: "past", label: "Past" }]} />
      {!items ? <StatsSkeleton count={3} /> : items.length === 0 ? (
        <Card className="space-y-2 py-12 text-center">
          <CalendarClock size={28} className="mx-auto" style={{ color: "var(--a-faint)" }} />
          <p className="text-sm" style={{ color: "var(--a-muted)" }}>{scope === "upcoming" ? "No upcoming bookings." : "No past bookings yet."}</p>
          {scope === "upcoming" && <Link href="/astrologer/schedule" className="text-sm font-medium" style={{ color: "var(--a-gold)" }}>Turn on bookings and set your hours</Link>}
        </Card>
      ) : (
        <div className="space-y-6">
          {groups.map((g) => (
            <div key={g.day} className="space-y-3">
              <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{g.day}</p>
              {g.rows.map((a) => {
                const I = ICON[a.channel];
                return (
                  <Card key={a.id} className="flex flex-wrap items-center gap-4 p-4">
                    <div className="w-24">
                      <p className="text-lg font-semibold" style={{ color: "var(--a-fg)" }}>{time(a.startAt)}</p>
                      <p className="text-xs" style={{ color: "var(--a-muted)" }}>{a.minutes} min{scope === "upcoming" && a.status === "confirmed" ? ` · ${untilText(a.startAt, now)}` : ""}</p>
                    </div>
                    <div className="min-w-[200px] flex-1 cursor-pointer" onClick={() => { setOpen(a); setNote(a.note ?? ""); }}>
                      <p className="flex items-center gap-2 font-medium" style={{ color: "var(--a-fg)" }}><I size={15} /> {a.customer.name} · {CH[a.channel]} <Badge tone={STATUS[a.status]?.tone ?? "muted"}>{STATUS[a.status]?.label ?? a.status}</Badge></p>
                      {a.question ? <p className="line-clamp-1 text-sm" style={{ color: "var(--a-muted)" }}>{a.question}</p> : <p className="text-sm" style={{ color: "var(--a-faint)" }}>No question written</p>}
                      <p className="text-xs" style={{ color: "var(--a-faint)" }}>{a.number} · you earn {rs(a.earningPaise ?? 0)}{a.cancel ? ` · ${a.cancel.reason}` : ""}</p>
                    </div>
                    {scope === "upcoming" && (
                      <div className="flex gap-2">
                        {a.join.open ? <AdminButton onClick={() => setWaiting(a)}>{a.join.otherIn ? "Join now (customer waiting)" : "Join"}</AdminButton> : <AdminButton variant="outline" disabled>Opens at {time(a.policy.joinOpensAt)}</AdminButton>}
                        {a.policy.canCancel && <AdminButton variant="ghost" onClick={() => setCancelling(a)}>Cancel</AdminButton>}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          ))}
          {next && <div className="text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </div>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title={open ? `${open.customer.name} · ${CH[open.channel]}` : ""} subtitle={open ? `${day(open.startAt)}, ${time(open.startAt)} · ${open.minutes} min` : ""}>
        {open && (
          <div className="space-y-4 text-sm" style={{ color: "var(--a-fg)" }}>
            <div className="flex flex-wrap gap-2"><Badge tone={STATUS[open.status]?.tone ?? "muted"}>{STATUS[open.status]?.label}</Badge><Badge tone="muted">{open.number}</Badge><Badge tone="gold">You earn {rs(open.earningPaise ?? 0)}</Badge>{open.pastSessions ? <Badge tone="blue">{open.pastSessions} past sessions with you</Badge> : null}</div>
            <div><p className="text-xs font-semibold uppercase" style={{ color: "var(--a-muted)" }}>Question</p><p>{open.question || "Not written"}</p></div>
            {open.intake ? (
              <div className="rounded-lg p-3" style={{ background: "var(--a-surface-2)" }}>
                <p className="text-xs font-semibold uppercase" style={{ color: "var(--a-muted)" }}>Birth details</p>
                <p>{open.intake.name} · {open.intake.gender}</p>
                <p>{open.intake.dob} {open.intake.birthTime ? `at ${open.intake.birthTime}` : ""} · {open.intake.birthPlace}</p>
              </div>
            ) : <p style={{ color: "var(--a-faint)" }}>No birth details saved.</p>}
            {open.cancel && <p style={{ color: "var(--a-muted)" }}>{open.cancel.by === "customer" ? "The customer" : open.cancel.by === "system" ? "System" : open.cancel.by === "admin" ? "Support" : "You"}: {open.cancel.reason}</p>}
            <Field label="Private note (only you see it)"><AdminTextarea rows={3} maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
            <AdminButton variant="outline" onClick={saveNote}>Save note</AdminButton>
          </div>
        )}
      </Drawer>

      <Drawer open={!!cancelling} onClose={() => { setCancelling(null); setReason(""); }} title="Cancel this booking?" subtitle={cancelling ? `${cancelling.customer.name} · ${day(cancelling.startAt)}, ${time(cancelling.startAt)}` : ""}>
        <div className="space-y-4 text-sm" style={{ color: "var(--a-fg)" }}>
          <p>The customer gets a full refund and sees your reason. Cancelling often counts against your ranking.</p>
          <Field label="Reason for the customer"><AdminTextarea rows={3} maxLength={300} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: I am unwell today" /></Field>
          <AdminButton variant="danger" disabled={reason.trim().length < 5} onClick={doCancel}>Cancel booking and refund</AdminButton>
        </div>
      </Drawer>

      {waiting && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true">
          <Card className="w-full max-w-sm space-y-3 p-6 text-center">
            <CalendarClock size={28} className="mx-auto" style={{ color: "var(--a-gold)" }} />
            <p className="text-lg font-semibold" style={{ color: "var(--a-fg)" }}>{waiting.join.otherIn ? "Connecting…" : `Waiting for ${waiting.customer.name}`}</p>
            <p className="text-sm" style={{ color: "var(--a-muted)" }}>{waiting.join.otherIn ? "The session opens in a moment." : `We told the customer you are here. If they do not join by ${time(waiting.policy.noShowAt)}, you are paid for the no-show.`}</p>
            <AdminButton variant="outline" onClick={() => { stop.current = true; setWaiting(null); }}>Leave the waiting room</AdminButton>
          </Card>
        </div>
      )}
    </div>
  );
}
