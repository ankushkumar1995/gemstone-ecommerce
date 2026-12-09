"use client";

/**
 * Refer an astrologer. Your code and link, and a tracker for every partner
 * who applied with it. Progress, fraud checks and the bonus are done on the
 * server; rules come from admin Program settings → Partner referrals.
 */

import { useEffect, useState } from "react";
import { CheckCircle2, Copy, Gift, MessageCircle, Share2, Users, XCircle } from "lucide-react";
import { AdminButton, Badge, Card, PageHeader, ProgressBar, StatCard, StatsSkeleton, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type PartnerReferralSettings, type PartnerReferralView } from "@/lib/astrologer-api";
import { usePartner } from "../../_components/partner-context";
import { fmtDateTime, inr } from "../../_components/demo";

type Data = { enabled: boolean; code: string | null; rules: PartnerReferralSettings; items: PartnerReferralView[]; stats: { invited: number; inProgress: number; earnedPaise: number; possiblePaise: number } };
const rs = (p: number) => inr(Math.round(p) / 100);
const STAGES = ["applied", "approved", "paid"] as const;
const LABEL: Record<PartnerReferralView["status"], string> = { applied: "Applied, in review", approved: "Approved, doing sessions", paid: "Bonus paid", expired: "Expired", rejected: "Not eligible" };

export default function ReferralPage() {
  const { me, loading } = usePartner();
  const { toast } = useAdminToast();
  const [d, setD] = useState<Data | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [origin, setOrigin] = useState("");
  const [now, setNow] = useState(0);
  useEffect(() => {
    let alive = true;
    void partnerApi.referral.get().then((r) => { if (!alive) return; if (r.ok) { setD(r.data); setNow(Date.now()); setOrigin(window.location.origin); } else setErr(r.message); });
    return () => { alive = false; };
  }, []);

  if (loading || !me) return <StatsSkeleton count={4} />;
  if (!d) return err ? <Card className="p-5 text-sm text-rose-700">{err}</Card> : <StatsSkeleton count={4} />;
  const R = d.rules;
  if (!d.enabled) {
    return (
      <div className="space-y-6">
        <PageHeader title="Refer an astrologer" subtitle="Invite good astrologers to AstroUnkle" />
        <Card className="p-5 text-sm" style={{ color: "var(--a-muted)" }}>The referral programme is not open right now. We will tell you in Notifications when it starts.</Card>
        {d.items.length > 0 && <List items={d.items} now={now} />}
      </div>
    );
  }

  const code = d.code ?? "";
  const link = `${origin}/astrologer/apply?ref=${encodeURIComponent(code)}`;
  const copy = (t: string) => { void navigator.clipboard?.writeText(t).then(() => toast("Copied", "success"), () => toast("Could not copy", "error")); };
  const waText = encodeURIComponent(`Namaste! Main AstroUnkle par consultations deta hoon. Aap bhi partner astrologer ban sakte hain. Mera code ${code} use karein: ${link}`);

  return (
    <div className="space-y-6">
      <PageHeader title="Refer an astrologer" subtitle={`Earn ${inr(R.bonus)} for every partner you bring who does well`} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={Users} value={d.stats.invited} label="Applied with your code" tone="royal" />
        <StatCard icon={CheckCircle2} value={d.stats.inProgress} label="In progress" tone="blue" />
        <StatCard icon={Gift} value={rs(d.stats.earnedPaise)} label="Bonus earned" tone="green" />
        <StatCard icon={Gift} value={rs(d.stats.possiblePaise)} label="Possible soon" tone="gold" />
      </div>

      <Card className="space-y-4 p-5">
        <p className="flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><Share2 size={16} /> Your code and link</p>
        <div className="flex items-center gap-2 rounded-lg px-3 py-2.5" style={{ background: "var(--a-gold-soft)" }}>
          <span className="flex-1 font-mono text-lg font-semibold tracking-wider" style={{ color: "var(--a-gold)" }}>{code}</span>
          <button type="button" aria-label="Copy code" onClick={() => copy(code)} style={{ color: "var(--a-gold)" }}><Copy size={16} /></button>
        </div>
        <div className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm" style={{ background: "var(--a-surface-2)", color: "var(--a-fg)" }}>
          <span className="min-w-0 flex-1 truncate">{link}</span>
          <button type="button" aria-label="Copy link" onClick={() => copy(link)}><Copy size={15} /></button>
        </div>
        <a href={`https://wa.me/?text=${waText}`} target="_blank" rel="noopener noreferrer"><AdminButton variant="outline"><MessageCircle size={15} /> Share on WhatsApp</AdminButton></a>
      </Card>

      <List items={d.items} now={now} />

      <Card className="p-5 text-sm">
        <p className="mb-2 font-semibold" style={{ color: "var(--a-fg)" }}>How it works</p>
        <ul className="list-disc space-y-1 pl-5" style={{ color: "var(--a-muted)" }}>
          <li>They apply with your link, or type your code on the form. The first code used counts.</li>
          <li>You get {inr(R.bonus)} when they are approved and finish {R.targetSessions} paid sessions within {R.windowDays} days of approval.</li>
          <li>Self-referrals (same mobile, email, PAN, bank account or UPI) are not eligible and can lead to a strike.</li>
          {R.yearCap > 0 && <li>Up to {R.yearCap} referral bonuses per calendar year.</li>}
          <li>The bonus is added to your earnings and follows the normal hold period.</li>
        </ul>
      </Card>
    </div>
  );
}

function List({ items, now }: { items: PartnerReferralView[]; now: number }) {
  return (
    <Card className="p-5">
      <p className="mb-3 font-semibold" style={{ color: "var(--a-fg)" }}>Your referrals</p>
      {items.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>No one has applied with your code yet.</p> : (
        <ul className="space-y-3">
          {items.map((r) => {
            const idx = STAGES.indexOf(r.status as (typeof STAGES)[number]);
            const ended = r.status === "expired" || r.status === "rejected";
            const daysLeft = r.status === "approved" && r.deadline ? Math.max(0, Math.ceil((Date.parse(r.deadline) - now) / 86_400_000)) : null;
            return (
              <li key={r.id} className="rounded-lg border p-4" style={{ borderColor: "var(--a-border)" }}>
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-medium" style={{ color: "var(--a-fg)" }}>{r.name}</p>
                  <span className="text-xs" style={{ color: "var(--a-muted)" }}>applied {fmtDateTime(r.appliedAt)}</span>
                  <span className="ml-auto"><Badge tone={r.status === "paid" ? "green" : ended ? "rose" : "gold"}>{LABEL[r.status]}</Badge></span>
                </div>
                {!ended && (
                  <ol className="mt-3 grid grid-cols-3 gap-1" aria-label="Progress">
                    {STAGES.map((s, i) => <li key={s} title={LABEL[s]} className="h-1.5 rounded-full" style={{ background: i <= idx ? "var(--a-gold)" : "var(--a-surface-2)" }} />)}
                  </ol>
                )}
                {r.status === "approved" && (
                  <div className="mt-3">
                    <div className="mb-1 flex justify-between text-xs" style={{ color: "var(--a-muted)" }}><span>{r.sessions}/{r.target} paid sessions</span>{daysLeft !== null && <span>{daysLeft} days left</span>}</div>
                    <ProgressBar value={Math.min(100, (r.sessions / Math.max(1, r.target)) * 100)} tone="gold" />
                  </div>
                )}
                {r.status === "paid" && <p className="mt-2 text-xs text-emerald-700">{rs(r.bonusPaise)} added{r.paidAt ? ` on ${fmtDateTime(r.paidAt)}` : ""}</p>}
                {r.reason && <p className="mt-2 flex items-center gap-1.5 text-xs" style={{ color: ended ? "#be123c" : "var(--a-muted)" }}>{ended && <XCircle size={13} />}{r.reason}</p>}
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}
