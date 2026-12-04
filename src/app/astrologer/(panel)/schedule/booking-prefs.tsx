"use client";
/**
 * Booked appointments: the astrologer's choices (on / off, chat / call /
 * video, lengths, bookings a day, notice time). Customers book only inside
 * the weekly hours on this page and never on leave days; the platform rules
 * (cancel, no-show, buffer) are shown so there are no surprises.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { CalendarClock } from "lucide-react";
import { AdminButton, AdminInput, Card, Field, Toggle, useAdminToast } from "@/app/admin/_components";
import { partnerApi } from "@/lib/astrologer-api";
import type { AppointmentPrefs } from "@/modules/appointments/appointment.service";
import type { AppointmentSettings } from "@/modules/astro-settings/astro-settings";

const CH: { k: keyof AppointmentPrefs["channels"]; label: string }[] = [{ k: "chat", label: "Chat" }, { k: "call", label: "Voice call" }, { k: "video", label: "Video call" }];

export function BookingPrefs({ hasHours, rates }: { hasHours: boolean; rates: { chat: number; call: number; video: number } }) {
  const { toast } = useAdminToast();
  const [p, setP] = useState<AppointmentPrefs | null>(null);
  const [platform, setPlatform] = useState<AppointmentSettings | null>(null);
  const [callsOn, setCallsOn] = useState({ call: true, video: true });
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void partnerApi.appointments.prefs().then((r) => {
      if (!live) return;
      if (!r.ok) return toast(r.message, "error");
      setP(r.data.prefs); setPlatform(r.data.platform); setCallsOn(r.data.callsOn);
    });
    return () => { live = false; };
  }, [toast]);
  if (!p || !platform) return <Card className="p-5"><p className="text-sm" style={{ color: "var(--a-muted)" }}>Loading booking settings…</p></Card>;
  const set = (patch: Partial<AppointmentPrefs>) => { setP({ ...p, ...patch }); setDirty(true); };
  const save = async (next = p) => {
    setSaving(true);
    const r = await partnerApi.appointments.savePrefs(next);
    setSaving(false);
    if (!r.ok) { toast(r.message, "error"); return; }
    setP(r.data.prefs); setDirty(false);
    toast(r.data.prefs.enabled ? "Bookings are on. Customers can book you inside your weekly hours." : "Booking settings saved", "success");
  };
  const usable = (k: keyof AppointmentPrefs["channels"]) => rates[k] > 0 && (k === "chat" || callsOn[k]);
  const price = (k: keyof AppointmentPrefs["channels"], m: number) => `₹${(rates[k] * m).toLocaleString("en-IN")}`;

  return (
    <Card className="space-y-4 p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><CalendarClock size={16} /> Booked appointments</p>
          <p className="mt-1 text-xs" style={{ color: "var(--a-muted)" }}>Customers pick a time inside your weekly hours and pay in advance.</p>
        </div>
        <Link href="/astrologer/appointments" className="text-xs font-medium" style={{ color: "var(--a-gold)" }}>My bookings</Link>
      </div>
      {!platform.enabled ? (
        <p className="text-sm" style={{ color: "var(--a-muted)" }}>Bookings are paused by AstroUnkle right now.</p>
      ) : (
        <>
          <Toggle checked={p.enabled} onChange={(v) => { const next = { ...p, enabled: v }; setP(next); void save(next); }} label="Take bookings" />
          {!hasHours && <p className="text-xs text-rose-700">Add and save your weekly hours first.</p>}
          <div className="space-y-2">
            <p className="text-xs font-medium" style={{ color: "var(--a-muted)" }}>Ways to book</p>
            {CH.map((c) => (
              <div key={c.k} className="flex items-center justify-between gap-2">
                {usable(c.k) ? <Toggle checked={p.channels[c.k]} onChange={(v) => set({ channels: { ...p.channels, [c.k]: v } })} label={c.label} /> : <span className="text-sm" style={{ color: "var(--a-faint)" }}>{c.label}</span>}
                <span className="text-xs" style={{ color: "var(--a-faint)" }}>{usable(c.k) ? `₹${rates[c.k]}/min` : rates[c.k] > 0 ? "Off for now" : "Set a rate first"}</span>
              </div>
            ))}
          </div>
          <div className="space-y-2">
            <p className="text-xs font-medium" style={{ color: "var(--a-muted)" }}>Lengths you offer</p>
            <div className="flex flex-wrap gap-2">
              {platform.durations.map((m) => {
                const on = p.durations.includes(m);
                return (
                  <button key={m} type="button" onClick={() => set({ durations: on ? p.durations.filter((x) => x !== m) : [...p.durations, m].sort((a, b) => a - b) })} aria-pressed={on}
                    className="rounded-full border px-3 py-1 text-sm" style={{ borderColor: on ? "var(--a-gold)" : "var(--a-border)", background: on ? "var(--a-gold-soft)" : "transparent", color: "var(--a-fg)" }}>
                    {m} min{usable("chat") ? ` · ${price("chat", m)}` : ""}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Bookings a day" hint="0 = no limit"><AdminInput type="number" min={0} max={40} value={p.maxPerDay} onChange={(e) => set({ maxPerDay: Math.max(0, Math.min(40, Number(e.target.value) || 0)) })} /></Field>
            <Field label="Notice (hours)" hint={`At least ${platform.minNoticeHours}`}><AdminInput type="number" min={platform.minNoticeHours} max={72} value={p.minNoticeHours} onChange={(e) => set({ minNoticeHours: Math.max(0, Math.min(72, Number(e.target.value) || 0)) })} /></Field>
          </div>
          {dirty && <AdminButton onClick={() => save()} loading={saving}>Save booking settings</AdminButton>}
          <ul className="space-y-1 rounded-lg p-3 text-xs" style={{ background: "var(--a-surface-2)", color: "var(--a-muted)" }}>
            <li>• Price is your per-minute rate × the length, paid before the booking.</li>
            <li>• {platform.bufferMin} min free after every booking; bookings open up to {platform.maxDaysAhead} days ahead.</li>
            <li>• Join from {platform.joinEarlyMin} min before. If you do not join within {platform.noShowMin} min, the customer gets a full refund.</li>
            <li>• If the customer does not come, you are paid on {100 - platform.customerNoShowRefundPct}% of the price. Late cancels pay you on {100 - platform.lateCancelRefundPct}%.</li>
            <li>• New instant chats stop {platform.guardMin} min before a booking, so you are free on time.</li>
          </ul>
        </>
      )}
    </Card>
  );
}
