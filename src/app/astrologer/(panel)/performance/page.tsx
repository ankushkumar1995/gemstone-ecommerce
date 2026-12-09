"use client";
/**
 * Performance: the partner's real numbers (acceptance, first reply, rating,
 * repeat customers, session length, missed requests, complaints, online
 * hours) against the targets the admin sets in Program settings. Tier goals
 * come from the same settings; the fee charged is the partner's commission.
 */
import { useEffect, useState } from "react";
import { Award, CheckCircle2, Clock, Gauge, MessageCircle, Repeat2, ShieldAlert, Star, Timer, XCircle } from "lucide-react";
import { BarChart, Card, PageHeader, ProgressBar, StatsSkeleton } from "@/app/admin/_components";
import { partnerApi, type KpiKey, type PartnerPerformance } from "@/lib/astrologer-api";
import { usePartner } from "../../_components/partner-context";

const META: Record<KpiKey, { label: string; unit: string; icon: typeof Gauge; tip: string }> = {
  acceptancePct: { label: "Acceptance rate", unit: "%", icon: CheckCircle2, tip: "Turn on sound and desktop alerts so no request is missed." },
  replySec: { label: "First reply time", unit: " sec", icon: Timer, tip: "Greet the customer with a quick reply the moment the chat opens." },
  rating: { label: "Average rating", unit: "/5", icon: Star, tip: "Sum up the remedy at the end of each chat. Clear answers get better ratings." },
  repeatPct: { label: "Repeat customers", unit: "%", icon: Repeat2, tip: "Add a private note after each session in My customers, so you remember them next time." },
  avgMinutes: { label: "Average session length", unit: " min", icon: MessageCircle, tip: "Ask for birth details early so the reading starts quickly." },
  missed7d: { label: "Missed requests (7 days)", unit: "", icon: XCircle, tip: "Go offline when you step away instead of leaving requests unanswered." },
  complaints30d: { label: "Complaints (30 days)", unit: "", icon: ShieldAlert, tip: "Stay polite even with difficult customers. You can end and report abusive chats." },
  onlineHours7d: { label: "Online hours (7 days)", unit: " h", icon: Clock, tip: "Evenings usually get the most requests." },
};
const dayLabel = (d: string) => new Date(`${d}T12:00:00+05:30`).toLocaleDateString("en-IN", { weekday: "short" });

export default function PerformancePage() {
  const { me, loading } = usePartner();
  const [p, setP] = useState<PartnerPerformance | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!me || me.status !== "approved") return;
    let alive = true;
    void partnerApi.insights.performance().then((r) => { if (!alive) return; if (r.ok) setP(r.data); else setErr(r.message); });
    return () => { alive = false; };
  }, [me]);

  if (loading || !me) return <StatsSkeleton count={4} />;
  if (me.status !== "approved") return (<div className="space-y-6"><PageHeader title="Performance" subtitle="How customers and the ranking see you" /><Card className="p-5 text-sm" style={{ color: "var(--a-muted)" }}>Your numbers show here once your profile is approved and you start taking sessions.</Card></div>);
  if (!p) return err ? <Card className="p-5 text-sm text-rose-700">{err}</Card> : <StatsSkeleton count={4} />;

  const score = p.score;
  return (
    <div className="space-y-6">
      <PageHeader title="Performance" subtitle="How customers and the ranking see you" />
      <div className="grid gap-6 lg:grid-cols-[1fr_22rem]">
        <Card className="p-5">
          <div className="flex flex-wrap items-center gap-6">
            <div className="relative flex h-28 w-28 items-center justify-center rounded-full" style={{ background: `conic-gradient(#c9942a ${(score ?? 0) * 3.6}deg, var(--a-surface-2) 0deg)` }} role="img" aria-label={score === null ? "Quality score not ready" : `Quality score ${score} out of 100`}>
              <div className="flex flex-col items-center justify-center rounded-full" style={{ background: "var(--a-surface)", width: 88, height: 88 }}>
                <span className="text-2xl font-bold" style={{ color: "var(--a-fg)" }}>{score ?? "–"}</span>
                <span className="text-[10px]" style={{ color: "var(--a-muted)" }}>quality score</span>
              </div>
            </div>
            <div className="min-w-0 flex-1 space-y-1 text-sm">
              <p className="font-semibold" style={{ color: "var(--a-fg)" }}>{score === null ? "Not enough sessions yet" : `${p.kpis.filter((k) => k.onTrack).length} of ${p.kpis.filter((k) => k.onTrack !== null).length} numbers on target`}</p>
              <p style={{ color: "var(--a-muted)" }}>Ranking uses rating, acceptance, reply time, repeat customers and complaints. Paid boosts do not exist.</p>
              <p style={{ color: "var(--a-muted)" }}>Last 30 days: {p.totals.sessions30d} sessions, {p.totals.minutes30d} minutes. Last 90 days: {p.totals.customers90d} customers.</p>
            </div>
          </div>
        </Card>
        <Card className="p-5">
          <p className="mb-3 font-semibold" style={{ color: "var(--a-fg)" }}>Online hours, last 7 days</p>
          <BarChart height={120} data={p.online7d.map((d) => ({ label: dayLabel(d.day), value: d.hours }))} />
        </Card>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        {p.kpis.map((k) => {
          const m = META[k.key];
          const I = m.icon;
          const good = k.onTrack;
          const v = k.value ?? 0;
          const pct = k.value === null ? 0 : k.better === "higher" ? Math.min(100, (v / Math.max(k.target * 1.25, 0.01)) * 100) : Math.min(100, (Math.max(k.target, 0.5) / Math.max(v, 0.5)) * 80);
          return (
            <Card key={k.key} className="p-4">
              <div className="flex items-center gap-3">
                <I size={18} style={{ color: good === null ? "var(--a-faint)" : good ? "var(--a-green, #047857)" : "#be123c" }} />
                <p className="flex-1 text-sm font-medium" style={{ color: "var(--a-fg)" }}>{m.label}</p>
                <p className="text-lg font-bold tabular-nums" style={{ color: "var(--a-fg)" }}>{k.value === null ? "–" : `${k.value}${m.unit}`}</p>
              </div>
              <div className="mt-2"><ProgressBar value={pct} tone={good === null ? "gold" : good ? "green" : "rose"} /></div>
              <p className="mt-1.5 text-xs" style={{ color: "var(--a-muted)" }}>
                Target {k.better === "higher" ? "at least" : "at most"} {k.target}{m.unit}. {good === null ? "Not enough data yet." : good ? "On track." : m.tip}
              </p>
              <p className="text-[11px]" style={{ color: "var(--a-faint)" }}>{k.basis}</p>
            </Card>
          );
        })}
      </div>
      {p.tiers.length > 0 && (
        <Card className="p-5">
          <p className="mb-4 flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><Award size={16} /> Partner tiers</p>
          <ol className="grid gap-3 md:grid-cols-4">
            {p.tiers.map((t) => {
              const mine = t.name === p.tier;
              return (
                <li key={t.name} className="rounded-lg border p-3" style={{ borderColor: mine ? "var(--a-gold)" : "var(--a-border)", background: mine ? "var(--a-gold-soft)" : undefined }}>
                  <p className="font-semibold" style={{ color: "var(--a-fg)" }}>{t.name} {mine && <span className="text-xs" style={{ color: "var(--a-gold)" }}>· you qualify</span>}</p>
                  <p className="text-sm" style={{ color: "var(--a-fg)" }}>Platform fee {t.feePct}%</p>
                  <p className="mt-1 text-xs" style={{ color: "var(--a-muted)" }}>{t.minRating > 0 ? `${t.minRating}+ rating, ` : ""}{t.minSessions.toLocaleString("en-IN")}+ sessions{t.minAcceptancePct > 0 ? `, ${t.minAcceptancePct}%+ acceptance` : ""}</p>
                </li>
              );
            })}
          </ol>
          <p className="mt-3 text-xs" style={{ color: "var(--a-muted)" }}>The admin reviews tiers and updates your fee. Your fee today is {p.commissionPct}%.</p>
        </Card>
      )}
      {p.tiers.length === 0 && <p className="text-xs" style={{ color: "var(--a-muted)" }}>Platform fee on your consultations: {p.commissionPct}%.</p>}
    </div>
  );
}
