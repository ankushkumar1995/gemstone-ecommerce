"use client";

import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import type { AstroProgramSettings } from "@/modules/astro-settings/astro-settings";
import { astroAdminApi } from "@/lib/admin-astro-api";
import { AdminBreadcrumb, AdminButton, AdminInput, AdminSelect, AdminTextarea, Card, Field, PageHeader, StatsSkeleton, Toggle, useAdminToast, useOnMount } from "../../../_components";

type S = AstroProgramSettings;

function Num({ label, hint, value, onChange, step = 1 }: { label: string; hint?: string; value: number; onChange: (n: number) => void; step?: number }) {
  return <Field label={label} hint={hint}><AdminInput type="number" step={step} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} /></Field>;
}

export function AstroSettingsForm() {
  const { toast } = useAdminToast();
  const [s, setS] = useState<S | null>(null);
  const [saving, setSaving] = useState(false);
  useOnMount(async () => { const r = await astroAdminApi.settings.get(); if (r.ok) setS(r.data); else toast(r.message, "error"); });
  if (!s) return <StatsSkeleton count={3} />;
  const set = <K extends keyof S>(k: K, v: S[K]) => setS({ ...s, [k]: v });

  const save = async () => {
    setSaving(true);
    const { updatedAt: _u, ...rest } = s;
    void _u;
    const r = await astroAdminApi.settings.update(rest);
    setSaving(false);
    if (r.ok) { setS(r.data); toast("Program settings saved", "success"); } else toast(r.message, "error");
  };

  return (
    <div className="space-y-6">
      <AdminBreadcrumb items={[{ label: "Astrologers", href: "/admin/astrologers" }, { label: "Program settings" }]} />
      <PageHeader title="Astrologer program settings" subtitle="Business rules used by onboarding, consultations, wallets and payouts." action={<AdminButton onClick={save} disabled={saving}>{saving ? "Saving…" : "Save settings"}</AdminButton>} />

      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Commission & rates</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Platform commission (%)" hint="Kept from every consultation" value={s.commissionPct} step={0.5} onChange={(n) => set("commissionPct", n)} />
          <Num label="Minimum rate (₹/min)" value={s.minRate} onChange={(n) => set("minRate", n)} />
          <Num label="Maximum rate (₹/min)" value={s.maxRate} onChange={(n) => set("maxRate", n)} />
          <Num label="Default chat rate" value={s.defaultRates.chat} onChange={(n) => set("defaultRates", { ...s.defaultRates, chat: n })} />
          <Num label="Default call rate" value={s.defaultRates.call} onChange={(n) => set("defaultRates", { ...s.defaultRates, call: n })} />
          <Num label="Default video rate" value={s.defaultRates.video} onChange={(n) => set("defaultRates", { ...s.defaultRates, video: n })} />
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Voice and video calls</p>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={s.calls.voice} onChange={(v) => set("calls", { ...s.calls, voice: v })} label="Voice calls" />
            <Toggle checked={s.calls.video} onChange={(v) => set("calls", { ...s.calls, video: v })} label="Video calls" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Ring time (sec)" hint="The astrologer's panel rings this long, then the request is missed" value={s.calls.ringSec} onChange={(n) => set("calls", { ...s.calls, ringSec: n })} />
          <Num label="Time to connect (sec)" hint="After answering, both must join within this time, else it ends with no charge" value={s.calls.joinSec} onChange={(n) => set("calls", { ...s.calls, joinSec: n })} />
          <Num label="Reconnect time (sec)" hint="A dropped side has this long to come back. The gap is never billed" value={s.calls.reconnectSec} onChange={(n) => set("calls", { ...s.calls, reconnectSec: n })} />
          <Num label="Keep recordings (days)" hint="Then deleted. Reported calls are kept until you delete them" value={s.calls.recordDays} onChange={(n) => set("calls", { ...s.calls, recordDays: n })} />
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.calls.record} onChange={(v) => set("calls", { ...s.calls, record: v })} label="Record call sound for safety (both sides are told)" />
          <Toggle checked={s.calls.freeOffer} onChange={(v) => set("calls", { ...s.calls, freeOffer: v })} label="First-chat free minutes also on a first call" />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Calls run on LiveKit (LIVEKIT_URL, LIVEKIT_API_KEY, LIVEKIT_API_SECRET). Billing starts only when both are connected and uses each astrologer&apos;s call and video rates. Video calls record sound only. Recordings stay in the private bucket and only admins can play them; every play is logged.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Booked appointments</p>
          <Toggle checked={s.appointments.enabled} onChange={(v) => set("appointments", { ...s.appointments, enabled: v })} label="Customers can book a time" />
        </div>
        <div className="space-y-2">
          <p className="text-xs font-medium" style={{ color: "var(--a-muted)" }}>Lengths astrologers may offer</p>
          <div className="flex flex-wrap gap-2">
            {([15, 30, 45, 60, 90] as const).map((m) => {
              const on = s.appointments.durations.includes(m);
              return <button key={m} type="button" aria-pressed={on} onClick={() => set("appointments", { ...s.appointments, durations: on ? s.appointments.durations.filter((x) => x !== m) : [...s.appointments.durations, m].sort((a, b) => a - b) })} className="rounded-full border px-3 py-1 text-sm" style={{ borderColor: on ? "var(--a-gold)" : "var(--a-border)", background: on ? "var(--a-gold-soft)" : "transparent", color: "var(--a-fg)" }}>{m} min</button>;
            })}
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Book at least (hours ahead)" value={s.appointments.minNoticeHours} onChange={(n) => set("appointments", { ...s.appointments, minNoticeHours: n })} />
          <Num label="Book up to (days ahead)" value={s.appointments.maxDaysAhead} onChange={(n) => set("appointments", { ...s.appointments, maxDaysAhead: n })} />
          <Num label="Free gap after each booking (min)" hint="Rounded up to 15 minutes" value={s.appointments.bufferMin} onChange={(n) => set("appointments", { ...s.appointments, bufferMin: n })} />
          <Num label="Free cancel or move until (hours before)" hint="Also free within 10 min of booking if the start is over an hour away" value={s.appointments.freeCancelHours} onChange={(n) => set("appointments", { ...s.appointments, freeCancelHours: n })} />
          <Num label="Refund on a late cancel (%)" hint="The astrologer is paid on the rest" value={s.appointments.lateCancelRefundPct} onChange={(n) => set("appointments", { ...s.appointments, lateCancelRefundPct: n })} />
          <Num label="Moves allowed per booking" value={s.appointments.rescheduleLimit} onChange={(n) => set("appointments", { ...s.appointments, rescheduleLimit: n })} />
          <Num label="Join opens (min before)" value={s.appointments.joinEarlyMin} onChange={(n) => set("appointments", { ...s.appointments, joinEarlyMin: n })} />
          <Num label="No-show after (min)" hint="Astrologer absent: full refund" value={s.appointments.noShowMin} onChange={(n) => set("appointments", { ...s.appointments, noShowMin: n })} />
          <Num label="Refund when the customer does not come (%)" value={s.appointments.customerNoShowRefundPct} onChange={(n) => set("appointments", { ...s.appointments, customerNoShowRefundPct: n })} />
          <Num label="Stop instant chats before a booking (min)" value={s.appointments.guardMin} onChange={(n) => set("appointments", { ...s.appointments, guardMin: n })} />
          <Num label="Upcoming bookings per customer" value={s.appointments.maxActivePerCustomer} onChange={(n) => set("appointments", { ...s.appointments, maxActivePerCustomer: n })} />
          <Field label="Reminders (minutes before, comma separated)"><AdminInput value={s.appointments.reminderMin.join(", ")} onChange={(e) => set("appointments", { ...s.appointments, reminderMin: e.target.value.split(/[\s,]+/).map(Number).filter((x) => Number.isInteger(x) && x > 0).slice(0, 5) })} /></Field>
        </div>
        <Toggle checked={s.appointments.allowExtend} onChange={(v) => set("appointments", { ...s.appointments, allowExtend: v })} label="Customers may continue after the booked time at the per-minute rate (when the astrologer is free)" />
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Price = the astrologer&apos;s per-minute rate × the length, paid from the wallet when booking. Commission is the same as for instant chats. Each astrologer turns bookings on and picks channels and lengths on their Schedule page.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Partner data and privacy</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Deletion grace period (days)" hint="The partner can cancel until then" value={s.partnerPrivacy.deletionGraceDays} onChange={(n) => set("partnerPrivacy", { ...s.partnerPrivacy, deletionGraceDays: n })} />
          <Num label="Full data archive every (days)" hint="0 = no limit" value={s.partnerPrivacy.fullExportEveryDays} onChange={(n) => set("partnerPrivacy", { ...s.partnerPrivacy, fullExportEveryDays: n })} />
          <Field label="Grievance Officer email"><AdminInput type="email" value={s.partnerPrivacy.grievanceEmail} maxLength={180} onChange={(e) => set("partnerPrivacy", { ...s.partnerPrivacy, grievanceEmail: e.target.value.trim() })} /></Field>
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Deletion requests show on the Partner Deletions page. Complete each one after the grace period and the final payout.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Partner monthly statements</p>
          <Toggle checked={s.partnerInvoice.gstOnFee} onChange={(v) => set("partnerInvoice", { ...s.partnerInvoice, gstOnFee: v })} label="Issue a GST tax invoice for the platform fee" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Company legal name"><AdminInput value={s.partnerInvoice.legalName} maxLength={160} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, legalName: e.target.value })} /></Field>
          <Field label="GSTIN"><AdminInput value={s.partnerInvoice.gstin} maxLength={15} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, gstin: e.target.value.toUpperCase() })} /></Field>
          <Field label="GST state code (2 digits)"><AdminInput value={s.partnerInvoice.stateCode} maxLength={2} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, stateCode: e.target.value.replace(/\D/g, "") })} /></Field>
          <Field label="PAN"><AdminInput value={s.partnerInvoice.pan} maxLength={10} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, pan: e.target.value.toUpperCase() })} /></Field>
          <Field label="CIN"><AdminInput value={s.partnerInvoice.cin} maxLength={30} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, cin: e.target.value.toUpperCase() })} /></Field>
          <Field label="SAC"><AdminInput value={s.partnerInvoice.sac} maxLength={8} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, sac: e.target.value.replace(/\D/g, "") })} /></Field>
          <Num label="GST on the fee (%)" value={s.partnerInvoice.feeGstPct} onChange={(n) => set("partnerInvoice", { ...s.partnerInvoice, feeGstPct: n })} />
        </div>
        <Field label="Registered address"><AdminInput value={s.partnerInvoice.address} maxLength={400} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, address: e.target.value })} /></Field>
        <Field label="Footer note (optional)"><AdminInput value={s.partnerInvoice.footer} maxLength={500} onChange={(e) => set("partnerInvoice", { ...s.partnerInvoice, footer: e.target.value })} /></Field>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Partners get a monthly earnings statement from the ledger. With the toggle on and a GSTIN filled, they also get a tax invoice for the platform fee (GST counted inside the fee). Confirm with your CA before turning it on.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Partner referrals (astrologer brings astrologer)</p>
          <Toggle checked={s.partnerReferral.enabled} onChange={(v) => set("partnerReferral", { ...s.partnerReferral, enabled: v })} label="Programme open" />
        </div>
        <div className="grid gap-4 sm:grid-cols-4">
          <Num label="Bonus (₹)" value={s.partnerReferral.bonus} onChange={(n) => set("partnerReferral", { ...s.partnerReferral, bonus: n })} />
          <Num label="Paid sessions needed" value={s.partnerReferral.targetSessions} onChange={(n) => set("partnerReferral", { ...s.partnerReferral, targetSessions: n })} />
          <Num label="Within (days of approval)" value={s.partnerReferral.windowDays} onChange={(n) => set("partnerReferral", { ...s.partnerReferral, windowDays: n })} />
          <Num label="Bonuses per partner per year (0 = no limit)" value={s.partnerReferral.yearCap} onChange={(n) => set("partnerReferral", { ...s.partnerReferral, yearCap: n })} />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Codes only count while the programme is open. Same mobile, email, PAN, bank or UPI as the referrer is rejected automatically. See every referral on the Partner Referrals page.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Account health (strikes and appeals)</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="A strike counts for (days)" value={s.health.strikeDays} onChange={(n) => set("health", { ...s.health, strikeDays: n })} />
          <Num label="Appeal within (days)" value={s.health.appealDays} onChange={(n) => set("health", { ...s.health, appealDays: n })} />
          <Num label="Appeal at least (characters)" value={s.health.appealMinChars} onChange={(n) => set("health", { ...s.health, appealMinChars: n })} />
        </div>
        <Field label="Policy shown to partners"><AdminTextarea rows={4} value={s.health.policy} maxLength={3000} onChange={(e) => set("health", { ...s.health, policy: e.target.value })} /></Field>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Give warnings, strikes and penalties and decide appeals on the Partner Health page.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Free follow-ups</p>
          <div className="flex flex-wrap gap-6">
            <Toggle checked={s.followUps.enabled} onChange={(v) => set("followUps", { ...s.followUps, enabled: v })} label="On" />
            <Toggle checked={s.followUps.defaultOffer} onChange={(v) => set("followUps", { ...s.followUps, defaultOffer: v })} label="New partners offer it by default" />
          </div>
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Default time to ask">
            <AdminSelect value={s.followUps.defaultWindowHours} onChange={(e) => set("followUps", { ...s.followUps, defaultWindowHours: Number(e.target.value) as 24 | 48 | 72 })}>
              <option value={24}>24 hours</option><option value={48}>48 hours</option><option value={72}>72 hours</option>
            </AdminSelect>
          </Field>
          <Num label="Astrologer must reply within (hours)" value={s.followUps.replyHours} onChange={(n) => set("followUps", { ...s.followUps, replyHours: n })} />
          <Num label="Paid minutes needed in the session" value={s.followUps.minPaidMinutes} onChange={(n) => set("followUps", { ...s.followUps, minPaidMinutes: n })} />
          <Num label="Question up to (characters)" value={s.followUps.questionMaxChars} onChange={(n) => set("followUps", { ...s.followUps, questionMaxChars: n })} />
          <Num label="Reply at least (characters)" value={s.followUps.replyMinChars} onChange={(n) => set("followUps", { ...s.followUps, replyMinChars: n })} />
          <Num label="Reply up to (characters)" value={s.followUps.replyMaxChars} onChange={(n) => set("followUps", { ...s.followUps, replyMaxChars: n })} />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>One question per paid session, free for the customer. Each astrologer can turn it off or choose 24, 48 or 72 hours. Missed replies lower their follow-up response rate.</p>
      </Card>
      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Partner performance</p>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Targets on each astrologer&apos;s Performance page. A number counts only when there is enough data (for example 5+ requests for acceptance).</p>
        <div className="grid gap-4 sm:grid-cols-4">
          <Num label="Acceptance at least (%)" value={s.performance.targets.acceptancePct} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, acceptancePct: n } })} />
          <Num label="First reply within (sec)" value={s.performance.targets.replySec} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, replySec: n } })} />
          <Num label="Rating at least" step={0.1} value={s.performance.targets.rating} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, rating: n } })} />
          <Num label="Repeat customers at least (%)" value={s.performance.targets.repeatPct} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, repeatPct: n } })} />
          <Num label="Average session at least (min)" value={s.performance.targets.avgMinutes} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, avgMinutes: n } })} />
          <Num label="Missed in 7 days at most" value={s.performance.targets.missed7d} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, missed7d: n } })} />
          <Num label="Complaints in 30 days at most" value={s.performance.targets.complaints30d} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, complaints30d: n } })} />
          <Num label="Online hours in 7 days at least" value={s.performance.targets.onlineHours7d} onChange={(n) => set("performance", { ...s.performance, targets: { ...s.performance.targets, onlineHours7d: n } })} />
        </div>
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <p className="text-xs font-medium" style={{ color: "var(--a-muted)" }}>Tiers shown to partners as goals (lowest first). Leave empty to hide. The fee is informational; you set each astrologer&apos;s commission on their page.</p>
            <AdminButton variant="outline" disabled={s.performance.tiers.length >= 6} onClick={() => set("performance", { ...s.performance, tiers: [...s.performance.tiers, { name: "New tier", minRating: 0, minSessions: 0, minAcceptancePct: 0, feePct: s.commissionPct }] })}><Plus size={14} /> Add tier</AdminButton>
          </div>
          {s.performance.tiers.map((t, i) => {
            const up = (patch: Partial<typeof t>) => set("performance", { ...s.performance, tiers: s.performance.tiers.map((x, j) => (j === i ? { ...x, ...patch } : x)) });
            return (
              <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_7rem_7rem_7rem_7rem_auto]">
                <Field label="Name"><AdminInput value={t.name} maxLength={30} onChange={(e) => up({ name: e.target.value })} /></Field>
                <Num label="Min rating" step={0.1} value={t.minRating} onChange={(n) => up({ minRating: n })} />
                <Num label="Min sessions" value={t.minSessions} onChange={(n) => up({ minSessions: n })} />
                <Num label="Min accept %" value={t.minAcceptancePct} onChange={(n) => up({ minAcceptancePct: n })} />
                <Num label="Fee %" value={t.feePct} onChange={(n) => up({ feePct: n })} />
                <AdminButton variant="ghost" aria-label="Remove tier" onClick={() => set("performance", { ...s.performance, tiers: s.performance.tiers.filter((_, j) => j !== i) })}><Trash2 size={14} /></AdminButton>
              </div>
            );
          })}
        </div>
        <Field label="Customer tags astrologers can use (comma separated)">
          <AdminInput key={s.performance.customerTags.join("|")} defaultValue={s.performance.customerTags.join(", ")} onBlur={(e) => set("performance", { ...s.performance, customerTags: [...new Set(e.target.value.split(",").map((x) => x.trim().slice(0, 20)).filter(Boolean))].slice(0, 12) })} />
        </Field>
      </Card>
      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Onboarding & moderation</p>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.requireKycForApproval} onChange={(v) => set("requireKycForApproval", v)} label="Require verified KYC to approve / go online" />
          <Toggle checked={s.reviewProfileEdits} onChange={(v) => set("reviewProfileEdits", v)} label="Review name/photo/bio edits" />
          <Toggle checked={s.moderateReviews} onChange={(v) => set("moderateReviews", v)} label="Moderate customer reviews" />
          <Toggle checked={s.maskContactInfo} onChange={(v) => set("maskContactInfo", v)} label="Mask phone/email/UPI in chats" />
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Consultations</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Minimum balance (minutes)" hint="Needed to start a session" value={s.minStartMinutes} onChange={(n) => set("minStartMinutes", n)} />
          <Num label="Accept timeout (sec)" value={s.requestTimeoutSec} onChange={(n) => set("requestTimeoutSec", n)} />
          <Num label="Join timeout (sec)" value={s.joinTimeoutSec} onChange={(n) => set("joinTimeoutSec", n)} />
          <Num label="Idle auto-end (sec)" hint="No heartbeat from either side" value={s.idleTimeoutSec} onChange={(n) => set("idleTimeoutSec", n)} />
          <Num label="Presence stale after (sec)" value={s.presenceStaleSec} onChange={(n) => set("presenceStaleSec", n)} />
          <Num label="Missed requests before auto-offline" value={s.maxMissedBeforeOffline} onChange={(n) => set("maxMissedBeforeOffline", n)} />
          <Num label="Free minutes on first chat" hint="New customers only, one per phone. 0 = offer off" value={s.firstSessionFreeMinutes} onChange={(n) => set("firstSessionFreeMinutes", n)} />
          <Num label="Astrologer paid for free minutes (%)" hint="Of their normal earning, paid by AstroUnkle" value={s.firstChat.astrologerPayPct} onChange={(n) => set("firstChat", { ...s.firstChat, astrologerPayPct: n })} />
          <Num label="Offer only up to rate (₹/min)" hint="0 = any astrologer. Caps the cost of each free chat" value={s.firstChat.maxRate} onChange={(n) => set("firstChat", { ...s.firstChat, maxRate: n })} />
        </div>
        {s.firstSessionFreeMinutes > 0 && (
          <p className="text-xs" style={{ color: "var(--a-muted)" }}>
            Cost of one free chat: up to {s.firstSessionFreeMinutes} min × the astrologer&apos;s earning per minute × {s.firstChat.astrologerPayPct}%{s.firstChat.maxRate > 0 ? `, at most about ₹${Math.round((s.firstSessionFreeMinutes * s.firstChat.maxRate * (100 - s.commissionPct) * s.firstChat.astrologerPayPct) / 10_000)} per new customer (at the default commission)` : ""}. Astrologers can opt out in their panel (Offers).
          </p>
        )}
        <Toggle checked={s.billFromFirstReply} onChange={(v) => set("billFromFirstReply", v)} label="Start chat billing only after the astrologer's first reply" />
      </Card>

      <Card className="space-y-4 p-5">
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Payouts & tax</p>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Hold period (days)" hint="Dispute window before earnings are payable" value={s.holdDays} onChange={(n) => set("holdDays", n)} />
          <Num label="Minimum payout (₹)" value={s.payoutMinAmount} onChange={(n) => set("payoutMinAmount", n)} />
          <Field label="Payout cycle"><AdminSelect value={s.payoutCycle} onChange={(e) => set("payoutCycle", e.target.value as S["payoutCycle"])}><option value="weekly">Weekly</option><option value="biweekly">Every 2 weeks</option><option value="monthly">Monthly</option></AdminSelect></Field>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><Toggle checked={s.gst.enabled} onChange={(v) => set("gst", { ...s.gst, enabled: v })} label="Charge GST on wallet recharge" /><Num label="GST rate (%)" value={s.gst.ratePct} step={0.5} onChange={(n) => set("gst", { ...s.gst, ratePct: n })} /></div>
          <div className="space-y-2">
            <Toggle checked={s.tds.enabled} onChange={(v) => set("tds", { ...s.tds, enabled: v })} label="Deduct TDS on payouts" />
            <div className="grid grid-cols-2 gap-3">
              <Num label="TDS with PAN (%)" value={s.tds.ratePct} step={0.5} onChange={(n) => set("tds", { ...s.tds, ratePct: n })} />
              <Num label="TDS without PAN (%)" value={s.tds.noPanRatePct} step={0.5} onChange={(n) => set("tds", { ...s.tds, noPanRatePct: n })} />
            </div>
          </div>
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Confirm GST and TDS treatment with your chartered accountant before turning these on. TDS is taken at the moment a payout is requested and shown to the partner.</p>
        <div className="border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>How payouts are sent</p>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Provider" hint="RazorpayX needs its keys and account number on the server">
              <AdminSelect value={s.payouts.provider} onChange={(e) => set("payouts", { ...s.payouts, provider: e.target.value as S["payouts"]["provider"] })}>
                <option value="manual">Manual (bank transfer + UTR)</option>
                <option value="razorpayx">RazorpayX (automatic)</option>
              </AdminSelect>
            </Field>
            <Field label="Weekly cycle day">
              <AdminSelect value={String(s.payouts.cycleWeekday)} onChange={(e) => set("payouts", { ...s.payouts, cycleWeekday: Number(e.target.value) })}>
                {["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((d, i) => <option key={d} value={i}>{d}</option>)}
              </AdminSelect>
            </Field>
            <Num label="Most per payout (₹, 0 = no limit)" value={s.payouts.maxPerRequest} onChange={(n) => set("payouts", { ...s.payouts, maxPerRequest: n })} />
          </div>
          <div className="mt-3 flex flex-wrap gap-6">
            <Toggle checked={s.payouts.autoCreate} onChange={(v) => set("payouts", { ...s.payouts, autoCreate: v })} label="Create payouts automatically on the cycle day" />
            <Toggle checked={s.payouts.requireVerifiedAccount} onChange={(v) => set("payouts", { ...s.payouts, requireVerifiedAccount: v })} label="Pay only to verified accounts" />
          </div>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Tips after a chat</p>
          <Toggle checked={s.tips.enabled} onChange={(v) => set("tips", { ...s.tips, enabled: v })} label="Customers can tip" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Quick amounts (₹)" hint="Comma separated, up to 6">
            <AdminInput value={s.tips.presets.join(", ")} onChange={(e) => set("tips", { ...s.tips, presets: e.target.value.split(",").map((x) => Math.floor(Number(x.trim()))).filter((n) => Number.isFinite(n) && n > 0).slice(0, 6) })} />
          </Field>
          <Num label="Most per chat (₹)" value={s.tips.maxPerChat} onChange={(n) => set("tips", { ...s.tips, maxPerChat: n })} />
          <Num label="Tip window (hours after the chat)" value={s.tips.windowHours} onChange={(n) => set("tips", { ...s.tips, windowHours: n })} />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Tips go 100% to the astrologer (no commission) and follow the same hold period.</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Waitlist</p>
          <Toggle checked={s.waitlist.enabled} onChange={(v) => set("waitlist", { ...s.waitlist, enabled: v })} label="Customers can wait for a busy astrologer" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Most people waiting" value={s.waitlist.maxSize} onChange={(n) => set("waitlist", { ...s.waitlist, maxSize: n })} />
          <Num label="Seconds to take a turn" value={s.waitlist.offerSec} onChange={(n) => set("waitlist", { ...s.waitlist, offerSec: n })} />
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Refer a friend</p>
          <Toggle checked={s.referral.enabled} onChange={(v) => set("referral", { ...s.referral, enabled: v })} label="New customers can enter a friend's code" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Bonus for the referrer (₹)" hint="Person who shared the code" value={s.referral.referrerReward} onChange={(n) => set("referral", { ...s.referral, referrerReward: n })} />
          <Num label="Bonus for the friend (₹)" hint="New customer" value={s.referral.refereeReward} onChange={(n) => set("referral", { ...s.referral, refereeReward: n })} />
          <Num label="Friend's first recharge at least (₹)" hint="Before GST" value={s.referral.minRecharge} onChange={(n) => set("referral", { ...s.referral, minRecharge: n })} />
          <Num label="Most paid referrals per month" hint="Per referrer. Over it, only the friend gets a bonus" value={s.referral.monthlyCap} onChange={(n) => set("referral", { ...s.referral, monthlyCap: n })} />
          <Num label="Code can be entered within (days)" hint="After the friend's sign-up" value={s.referral.applyWithinDays} onChange={(n) => set("referral", { ...s.referral, applyWithinDays: n })} />
          <Num label="Recharge must happen within (days)" hint="After entering the code" value={s.referral.qualifyWithinDays} onChange={(n) => set("referral", { ...s.referral, qualifyWithinDays: n })} />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Bonuses go to the bonus balance: usable on consultations, never paid out as cash. Nothing is paid when the code is entered, only after the friend&apos;s recharge. Changes apply to codes entered from now on. Several sign-ups from one network for the same referrer are held for review in Refer a friend.</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Remedy suggestions in chat</p>
          <Toggle checked={s.remedy.enabled} onChange={(v) => set("remedy", { ...s.remedy, enabled: v })} label="Astrologers can suggest products and poojas" />
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.remedy.allowProducts} onChange={(v) => set("remedy", { ...s.remedy, allowProducts: v })} label="Shop products" />
          <Toggle checked={s.remedy.allowPoojas} onChange={(v) => set("remedy", { ...s.remedy, allowPoojas: v })} label="Poojas and havans" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Astrologer commission (%)" hint="Of the item's paid price, after discount, without shipping / tax" value={s.remedy.commissionPct} step={0.5} onChange={(n) => set("remedy", { ...s.remedy, commissionPct: n })} />
          <Num label="Purchase counts within (days)" hint="After the suggestion" value={s.remedy.attributionDays} onChange={(n) => set("remedy", { ...s.remedy, attributionDays: n })} />
          <Num label="Commission final after (days)" hint="After delivery or the pooja. Returns window" value={s.remedy.confirmAfterDays} onChange={(n) => set("remedy", { ...s.remedy, confirmAfterDays: n })} />
          <Num label="Most suggestions per chat" value={s.remedy.maxPerChat} onChange={(n) => set("remedy", { ...s.remedy, maxPerChat: n })} />
          <Num label="Most commission per sale (₹)" hint="0 = no limit" value={s.remedy.maxCommission} onChange={(n) => set("remedy", { ...s.remedy, maxCommission: n })} />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>The % is fixed on each card when it is sent, so a change here applies to new suggestions only. If two astrologers suggest the same item, the latest one before the purchase gets the commission. Cancels and refunds reverse it automatically. All sales are in Remedy sales.</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Push notifications (app)</p>
          <Toggle checked={s.push.enabled} onChange={(v) => set("push", { ...s.push, enabled: v })} label="Send push notifications" />
        </div>
        <div className="flex flex-wrap gap-6">
          {([["live", "Astrologer went live"], ["reminders", "\"Remind me\" lives"], ["chat", "Chat, your turn"], ["wallet", "Low balance"], ["orders", "Orders & bookings"], ["astro", "Gochar (planet) alerts"], ["daily", "Daily rashifal (Aaj ka din)"]] as const).map(([k, label]) => (
            <Toggle key={k} checked={s.push.groups[k]} onChange={(v) => set("push", { ...s.push, groups: { ...s.push.groups, [k]: v } })} label={label} />
          ))}
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Default quiet hours from" hint="IST, 24 hour (HH:MM)"><AdminInput value={s.push.quietStart} maxLength={5} onChange={(e) => set("push", { ...s.push, quietStart: e.target.value })} /></Field>
          <Field label="Quiet hours until" hint="Customers can change their own"><AdminInput value={s.push.quietEnd} maxLength={5} onChange={(e) => set("push", { ...s.push, quietEnd: e.target.value })} /></Field>
          <Num label="Most live alerts per customer per day" hint="0 = no limit" value={s.push.liveDailyCap} onChange={(n) => set("push", { ...s.push, liveDailyCap: n })} />
          <Num label="Most followers alerted per live" value={s.push.liveFanoutMax} onChange={(n) => set("push", { ...s.push, liveFanoutMax: n })} />
          <Num label="New message alert at most every (sec)" hint="Per chat; the newest replaces the older" value={s.push.chatCooldownSec} onChange={(n) => set("push", { ...s.push, chatCooldownSec: n })} />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>During quiet hours, chat, &quot;your turn&quot; and low-balance alerts still come through. Other alerts wait until the end, and live alerts that would be out of date by then are dropped. Delivery, failures and a test send are in Push notifications.</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Life expectancy calculator (app and website)</p>
          <Toggle checked={s.longevity.enabled} onChange={(v) => set("longevity", { ...s.longevity, enabled: v })} label="Show the calculator" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Youngest age allowed" hint="18 to 40" value={s.longevity.minAge} onChange={(n) => set("longevity", { ...s.longevity, minAge: n })} />
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.longevity.showHealthAge} onChange={(v) => set("longevity", { ...s.longevity, showHealthAge: v })} label="Show “health age”" />
          <Toggle checked={s.longevity.showAstroLink} onChange={(v) => set("longevity", { ...s.longevity, showAstroLink: v })} label="Show astrologer and remedy links" />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Based on India&apos;s official life table (SRS 2016-20) and large published studies on smoking, weight, BP, diabetes, exercise, sleep, food, alcohol and stress. Results are shown as a range, never one age. Answers are not stored. The research numbers live in code with their sources, so a change goes through review.</p>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>AI palm reading (app)</p>
          <Toggle checked={s.palm.enabled} onChange={(v) => set("palm", { ...s.palm, enabled: v })} label="Show palm reading" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Readings per person per day" hint="Each reading is two AI calls (about ₹1-2)" value={s.palm.dailyLimit} onChange={(n) => set("palm", { ...s.palm, dailyLimit: n })} />
          <Field label="Reading model" hint="Writes the reading"><AdminInput value={s.palm.readModel} onChange={(e) => set("palm", { ...s.palm, readModel: e.target.value.trim() })} placeholder="gemini-3.5-flash-lite" /></Field>
          <Field label="Backup model" hint="Used when the reading model is busy"><AdminInput value={s.palm.fallbackModel} onChange={(e) => set("palm", { ...s.palm, fallbackModel: e.target.value.trim() })} placeholder="gemini-flash-latest" /></Field>
          <Field label="Marking model" hint="Finds the lines on the photo"><AdminInput value={s.palm.markModel} onChange={(e) => set("palm", { ...s.palm, markModel: e.target.value.trim() })} placeholder="gemini-robotics-er-2-preview" /></Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.palm.marks} onChange={(v) => set("palm", { ...s.palm, marks: v })} label="Draw the lines and mounts on the photo" />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>Needs GEMINI_API_KEY on the server (use a paid-tier key so photos are not used for training). Photos are sent to the AI once and never stored; unclear photos do not count against the limit.</p>
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>AI face reading, Samudrik Shastra (app)</p>
          <Toggle checked={s.face.enabled} onChange={(v) => set("face", { ...s.face, enabled: v })} label="Show face reading" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Readings per person per day" hint="Each reading is a few AI calls (about ₹1-2)" value={s.face.dailyLimit} onChange={(n) => set("face", { ...s.face, dailyLimit: n })} />
          <Field label="Reading model" hint="Writes the reading"><AdminInput value={s.face.readModel} onChange={(e) => set("face", { ...s.face, readModel: e.target.value.trim() })} placeholder="gemini-3.5-flash-lite" /></Field>
          <Field label="Backup model" hint="Used when the reading model is busy"><AdminInput value={s.face.fallbackModel} onChange={(e) => set("face", { ...s.face, fallbackModel: e.target.value.trim() })} placeholder="gemini-flash-latest" /></Field>
          <Field label="Marking model" hint="Finds the face points on the photo"><AdminInput value={s.face.markModel} onChange={(e) => set("face", { ...s.face, markModel: e.target.value.trim() })} placeholder="gemini-robotics-er-2-preview" /></Field>
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.face.marks} onChange={(v) => set("face", { ...s.face, marks: v })} label="Measure the face and draw the zones and points on the photo" />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>The face photo is sent to the AI once and never stored; the customer agrees first. The reading never comments on looks, skin colour, weight, age, caste or health. Photos of children are refused.</p>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Live sessions</p>
          <Toggle checked={s.live.enabled} onChange={(v) => set("live", { ...s.live, enabled: v })} label="Astrologers can go live" />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Time limit (minutes)" hint="A live ends by itself after this" value={s.live.maxMinutes} onChange={(n) => set("live", { ...s.live, maxMinutes: n })} />
          <Num label="Default slow mode (sec)" hint="Between two comments from one viewer" value={s.live.slowSec} onChange={(n) => set("live", { ...s.live, slowSec: n })} />
          <Num label="Most questions waiting" value={s.live.maxQueue} onChange={(n) => set("live", { ...s.live, maxQueue: n })} />
        </div>
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Gifts (paid from the wallet, commission applies)</p>
          <AdminButton variant="outline" onClick={() => set("live", { ...s.live, gifts: [...s.live.gifts, { id: `gift-${s.live.gifts.length + 1}`, name: "New gift", emoji: "🎁", price: 10 }] })} disabled={s.live.gifts.length >= 12}><Plus size={15} />Add gift</AdminButton>
        </div>
        {s.live.gifts.map((g, i) => {
          const upd = (patch: Partial<typeof g>) => set("live", { ...s.live, gifts: s.live.gifts.map((x, k) => (k === i ? { ...x, ...patch } : x)) });
          return (
            <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_80px_1fr_auto]">
              <Field label="Id" hint="Lowercase, no spaces"><AdminInput value={g.id} onChange={(e) => upd({ id: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "") })} /></Field>
              <Field label="Name"><AdminInput value={g.name} maxLength={30} onChange={(e) => upd({ name: e.target.value })} /></Field>
              <Field label="Emoji"><AdminInput value={g.emoji} maxLength={8} onChange={(e) => upd({ emoji: e.target.value })} /></Field>
              <Num label="Price (₹)" value={g.price} onChange={(n) => upd({ price: n })} />
              <button type="button" aria-label="Remove gift" onClick={() => set("live", { ...s.live, gifts: s.live.gifts.filter((_, k) => k !== i) })} className="mb-1 rounded-md p-2 text-rose-600 hover:bg-rose-500/10"><Trash2 size={16} /></button>
            </div>
          );
        })}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Gift combos" hint="Comma separated, up to 4 (1 = single gift)">
            <AdminInput value={s.live.giftCombos.join(", ")} onChange={(e) => set("live", { ...s.live, giftCombos: [...new Set(e.target.value.split(",").map((x) => Math.floor(Number(x.trim()))).filter((n) => Number.isFinite(n) && n >= 1 && n <= 100))].slice(0, 4) })} />
          </Field>
          <Num label="Full-screen animation from (₹)" hint="Gift price × combo" value={s.live.bigGiftAt} onChange={(n) => set("live", { ...s.live, bigGiftAt: n })} />
        </div>
        <div className="space-y-3 border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Live video (LiveKit, billed per minute)</p>
            <Toggle checked={s.live.video.enabled} onChange={(v) => set("live", { ...s.live, video: { ...s.live.video, enabled: v } })} label="Astrologers can turn on camera or mic" />
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Field label="Quality for viewers" hint="540p is sharp on a phone and uses less than half the data">
              <AdminSelect value={s.live.video.quality} onChange={(e) => set("live", { ...s.live, video: { ...s.live.video, quality: e.target.value === "720p" ? "720p" : "540p" } })}>
                <option value="540p">540p (recommended)</option>
                <option value="720p">720p</option>
              </AdminSelect>
            </Field>
            <Num label="Stop video after no viewer for (sec)" hint="30 to 900. Starts again when someone joins" value={s.live.video.idleStopSec} onChange={(n) => set("live", { ...s.live, video: { ...s.live.video, idleStopSec: n } })} />
          </div>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Toggle checked={s.live.video.waitForViewers} onChange={(v) => set("live", { ...s.live, video: { ...s.live.video, waitForViewers: v } })} label="Send video only while someone is watching" />
            <Toggle checked={s.live.video.allowAudioOnly} onChange={(v) => set("live", { ...s.live, video: { ...s.live.video, allowAudioOnly: v } })} label="Allow audio-only lives" />
          </div>
          <div className="grid items-end gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2"><Toggle checked={s.live.video.realtime} onChange={(v) => set("live", { ...s.live, video: { ...s.live.video, realtime: v } })} label="Real-time viewing in the app (under 1 second behind, HD)" /></div>
            <Num label="Real-time seats per live" hint="Viewers after this get the 5 to 10 s copy" value={s.live.video.realtimeMaxViewers} onChange={(n) => set("live", { ...s.live, video: { ...s.live.video, realtimeMaxViewers: n } })} />
          </div>
          <p className="text-xs" style={{ color: "var(--a-muted)" }}>Real-time seats are billed per viewer (about ₹6 to ₹7 per viewer per hour in HD, lower on weak networks). The 5 to 10 s copy below is billed once per live, however many watch.</p>
          <p className="text-xs" style={{ color: "var(--a-muted)" }}>The astrologer&apos;s camera is free; the copy sent to viewers is billed per minute (audio about 4 times cheaper than video). With &quot;only while someone is watching&quot;, a live nobody watches costs nothing, and the first viewer sees the video after about 10 seconds.</p>
        </div>
        <div className="border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Super Chat (paid priority question)</p>
            <Toggle checked={s.live.superChat.enabled} onChange={(v) => set("live", { ...s.live, superChat: { ...s.live.superChat, enabled: v } })} label="Viewers can pay to jump the line" />
          </div>
          {s.live.superChat.tiers.map((t, i) => {
            const upd = (patch: Partial<typeof t>) => set("live", { ...s.live, superChat: { ...s.live.superChat, tiers: s.live.superChat.tiers.map((x, k) => (k === i ? { ...x, ...patch } : x)) } });
            return (
              <div key={i} className="mb-2 grid items-end gap-3 sm:grid-cols-[1fr_1fr_auto]">
                <Num label="Price (₹)" value={t.price} onChange={(n) => upd({ price: n })} />
                <Num label="Highlight on screen (seconds)" value={t.pinSec} onChange={(n) => upd({ pinSec: n })} />
                <button type="button" aria-label="Remove tier" disabled={s.live.superChat.tiers.length <= 1} onClick={() => set("live", { ...s.live, superChat: { ...s.live.superChat, tiers: s.live.superChat.tiers.filter((_, k) => k !== i) } })} className="mb-1 rounded-md p-2 text-rose-600 hover:bg-rose-500/10 disabled:opacity-30"><Trash2 size={16} /></button>
              </div>
            );
          })}
          <AdminButton variant="outline" onClick={() => set("live", { ...s.live, superChat: { ...s.live.superChat, tiers: [...s.live.superChat.tiers, { price: 501, pinSec: 600 }] } })} disabled={s.live.superChat.tiers.length >= 4}><Plus size={15} />Add tier</AdminButton>
          <p className="mt-2 text-xs" style={{ color: "var(--a-muted)" }}>Higher amounts go first in the line. Kept only when the astrologer answers (platform commission applies). Skipped, muted, left or unanswered when the live ends: refunded to the wallet automatically.</p>
        </div>
        <div className="border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Comment filter</p>
          <div className="grid gap-4 sm:grid-cols-[1fr_220px]">
            <WordsBox words={s.live.blockedWords} onChange={(w) => set("live", { ...s.live, blockedWords: w })} />
            <Num label="Auto mute after (hidden comments)" hint="In one live. 0 = never" value={s.live.autoMuteStrikes} onChange={(n) => set("live", { ...s.live, autoMuteStrikes: Math.max(0, Math.min(20, n)) })} />
          </div>
          <p className="mt-2 text-xs" style={{ color: "var(--a-muted)" }}>Common Hindi, Hinglish and English abuse is already blocked, also when written with tricks (f@ck, ch00t, m a d a r). Add more words here. A caught comment is shown only to the person who wrote it. The same comment again within 2 minutes is refused. Abusive questions and Super Chats are refused before any charge.</p>
        </div>
        <div className="border-t pt-4" style={{ borderColor: "var(--a-border)" }}>
          <p className="mb-3 text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Live console defaults</p>
          <div className="grid gap-4 sm:grid-cols-2">
            <LinesBox label="Quick replies" hint="One tap sends it. {name} = the viewer being replied to" lines={s.live.quickReplies} onChange={(v) => set("live", { ...s.live, quickReplies: v })} />
            <LinesBox label="Ask your viewers" hint="One tap posts and pins it" lines={s.live.askTemplates} onChange={(v) => set("live", { ...s.live, askTemplates: v })} />
          </div>
          <p className="mt-2 text-xs" style={{ color: "var(--a-muted)" }}>Astrologers see these until they save their own list in the live console. One per line, up to 12 each.</p>
        </div>
      </Card>

      <Card className="space-y-4 p-5">
        <div className="flex items-center justify-between"><p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Wallet recharge packs</p><AdminButton variant="outline" onClick={() => set("rechargePacks", [...s.rechargePacks, { amount: 300, bonus: 0, tag: "" }])} disabled={s.rechargePacks.length >= 12}><Plus size={15} />Add pack</AdminButton></div>
        {s.rechargePacks.map((p, i) => (
          <div key={i} className="grid items-end gap-3 sm:grid-cols-[1fr_1fr_1fr_auto]">
            <Num label="Pay (₹)" value={p.amount} onChange={(n) => set("rechargePacks", s.rechargePacks.map((x, k) => (k === i ? { ...x, amount: n } : x)))} />
            <Num label="Bonus (₹)" value={p.bonus} onChange={(n) => set("rechargePacks", s.rechargePacks.map((x, k) => (k === i ? { ...x, bonus: n } : x)))} />
            <Field label="Tag"><AdminSelect value={p.tag ?? ""} onChange={(e) => set("rechargePacks", s.rechargePacks.map((x, k) => (k === i ? { ...x, tag: e.target.value as "" | "Popular" | "Best value" } : x)))}><option value="">None</option><option value="Popular">Popular</option><option value="Best value">Best value</option></AdminSelect></Field>
            <button type="button" aria-label="Remove pack" disabled={s.rechargePacks.length <= 1} onClick={() => set("rechargePacks", s.rechargePacks.filter((_, k) => k !== i))} className="mb-1 rounded-md p-2 text-rose-600 hover:bg-rose-500/10 disabled:opacity-30"><Trash2 size={16} /></button>
          </div>
        ))}
      </Card>
    </div>
  );
}

/** Extra filtered words: one per line or comma separated. Keeps the typed text so commas and new lines are not eaten while typing. */
function WordsBox({ words, onChange }: { words: string[]; onChange: (w: string[]) => void }) {
  const [raw, setRaw] = useState(() => words.join("\n"));
  const parse = (v: string) => [...new Set(v.split(/[\n,]/).map((x) => x.trim().toLowerCase()).filter((x) => x.length >= 2 && x.length <= 40))].slice(0, 300);
  return (
    <Field label="Extra blocked words" hint={`${words.length} added · one per line or comma separated`}>
      <AdminTextarea value={raw} rows={4} maxLength={8000} onChange={(e) => { setRaw(e.target.value); onChange(parse(e.target.value)); }}
        placeholder={"word one\nword two"} aria-label="Extra blocked words" />
    </Field>
  );
}

/** A list edited as lines (keeps the typed text while typing). */
function LinesBox({ label, hint, lines, onChange }: { label: string; hint: string; lines: string[]; onChange: (v: string[]) => void }) {
  const [raw, setRaw] = useState(() => lines.join("\n"));
  const parse = (v: string) => [...new Set(v.split("\n").map((x) => x.replace(/\s+/g, " ").trim()).filter((x) => x.length >= 2).map((x) => x.slice(0, 200)))].slice(0, 12);
  return (
    <Field label={label} hint={`${lines.length}/12 · ${hint}`}>
      <AdminTextarea value={raw} rows={6} maxLength={4000} onChange={(e) => { setRaw(e.target.value); onChange(parse(e.target.value)); }} aria-label={label} />
    </Field>
  );
}
