"use client";

/**
 * Dashboard "today" block: today's earnings, sessions and online time, the
 * next payout, the last 7 days, the next appointments and latest reviews.
 * All from the server (/api/v1/astrologer/insights/dashboard), refreshed
 * every minute while the tab is open.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BellRing, CalendarDays, Clock, IndianRupee, Landmark, MessageCircle, Star } from "lucide-react";
import { Card, LineChart, StatCard, StatsSkeleton } from "@/app/admin/_components";
import { partnerApi, type PartnerDashboard } from "@/lib/astrologer-api";
import { CHANNEL_LABEL, Stars, fmtDateTime, inr } from "./demo";

const rs = (paise: number) => inr(Math.round(paise) / 100);
const dur = (sec: number) => {
  const m = Math.floor(sec / 60);
  return m < 60 ? `${m}m` : `${Math.floor(m / 60)}h ${m % 60}m`;
};
const dayLabel = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short" });

export function DashboardToday() {
  const [d, setD] = useState<PartnerDashboard | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await partnerApi.insights.dashboard();
    if (r.ok) { setD(r.data); setErr(null); } else setErr(r.message);
  }, []);
  useEffect(() => {
    const first = setTimeout(() => { void load(); }, 0);
    const t = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    return () => { clearTimeout(first); clearInterval(t); };
  }, [load]);

  if (!d) return err ? <Card className="p-5 text-sm text-rose-700">{err}</Card> : <StatsSkeleton count={4} />;
  const week = d.week.reduce((a, b) => a + b.paise, 0);
  const payoutLabel = d.payout.openPaise !== null ? `In payout (${d.payout.openStatus})` : d.payout.availablePaise >= d.payout.minPayoutPaise ? "Ready to withdraw" : `Withdraw from ${rs(d.payout.minPayoutPaise)}`;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={IndianRupee} value={rs(d.today.earnedPaise)} label="Earned today" tone="green" />
        <StatCard icon={MessageCircle} value={d.today.sessions} label="Sessions today" tone="royal" />
        <StatCard icon={Clock} value={dur(d.today.onlineSec)} label="Online today" tone="blue" />
        <StatCard icon={Landmark} value={rs(d.payout.openPaise ?? d.payout.availablePaise)} label={payoutLabel} tone="gold" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="font-semibold" style={{ color: "var(--a-fg)" }}>Last 7 days · {rs(week)}</p>
            <Link href="/astrologer/earnings" className="text-sm font-medium" style={{ color: "var(--a-gold)" }}>Earnings</Link>
          </div>
          {week > 0 ? <LineChart data={d.week.map((x) => Math.round(x.paise / 100))} height={150} /> : <p className="py-10 text-center text-sm" style={{ color: "var(--a-faint)" }}>No earnings in the last 7 days yet.</p>}
          <div className="mt-1 flex justify-between text-[11px]" style={{ color: "var(--a-faint)" }}>{d.week.map((x) => <span key={x.day}>{dayLabel(x.day)}</span>)}</div>
          {d.payout.onHoldPaise > 0 && <p className="mt-2 text-xs" style={{ color: "var(--a-muted)" }}>{rs(d.payout.onHoldPaise)} is in the hold period and becomes withdrawable later.</p>}
        </Card>
        <Card className="space-y-2 p-5">
          <p className="font-semibold" style={{ color: "var(--a-fg)" }}>Quick links</p>
          {[
            { href: "/astrologer/requests", icon: BellRing, label: "Live requests" },
            { href: "/astrologer/schedule", icon: CalendarDays, label: "Set working hours" },
            { href: "/astrologer/reviews", icon: Star, label: "Reply to reviews" },
            { href: "/astrologer/payouts", icon: Landmark, label: "Payouts" },
          ].map((l) => (
            <Link key={l.href} href={l.href} className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm hover:bg-black/[0.03]" style={{ color: "var(--a-fg)" }}><l.icon size={16} style={{ color: "var(--a-gold)" }} />{l.label}</Link>
          ))}
        </Card>
      </div>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><CalendarDays size={16} /> Next appointments</p>
            <Link href="/astrologer/appointments" className="text-sm font-medium" style={{ color: "var(--a-gold)" }}>All</Link>
          </div>
          {d.appointments.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>No booked appointments coming up.</p> : (
            <ul className="space-y-2">{d.appointments.map((a) => (
              <li key={a.id} className="text-sm">
                <p style={{ color: "var(--a-fg)" }}>{a.name} · {CHANNEL_LABEL[a.channel as keyof typeof CHANNEL_LABEL] ?? a.channel}{a.status === "live" ? " · on now" : ""}</p>
                <p className="text-xs" style={{ color: "var(--a-muted)" }}>{fmtDateTime(a.startAt)} · {a.minutes} min</p>
              </li>
            ))}</ul>
          )}
        </Card>
        <Card className="p-5">
          <div className="mb-3 flex items-center justify-between">
            <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><Star size={16} /> Latest reviews</p>
            <Link href="/astrologer/reviews" className="text-sm font-medium" style={{ color: "var(--a-gold)" }}>All</Link>
          </div>
          {d.reviews.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>No reviews yet.</p> : (
            <ul className="space-y-3">{d.reviews.map((r) => (
              <li key={r.id} className="text-sm">
                <p className="flex items-center gap-2" style={{ color: "var(--a-fg)" }}>{r.name} <Stars value={r.stars} size={11} /></p>
                {r.text ? <p className="line-clamp-2" style={{ color: "var(--a-muted)" }}>{r.text}</p> : null}
              </li>
            ))}</ul>
          )}
        </Card>
      </div>
    </div>
  );
}
