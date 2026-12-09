"use client";

/**
 * Account health. Everything that affects the partner's standing, with the
 * reason: warnings, strikes (expire), penalties (money taken back), complaints
 * about them (no customer names), reports they filed, appeals, and the account
 * timeline. All from the server; rules and policy text come from admin
 * Program settings → Account health.
 */

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, FileWarning, Gavel, HeartPulse, IndianRupee, Scale, ShieldCheck } from "lucide-react";
import { AdminButton, AdminTextarea, Badge, Card, Modal, PageHeader, StatCard, StatsSkeleton, Timeline, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type HealthItemView, type PartnerHealth } from "@/lib/astrologer-api";
import { usePartner } from "../../_components/partner-context";
import { fmtDateTime, inr, timeAgo } from "../../_components/demo";
import { STATUS_META } from "../../_components/status-meta";

const rs = (paise: number) => inr(Math.round(paise) / 100);
const DAY = 86_400_000;

export default function AccountHealthPage() {
  const { me, loading } = usePartner();
  const { toast } = useAdminToast();
  const [h, setH] = useState<PartnerHealth | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [appealFor, setAppealFor] = useState<HealthItemView | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [showPolicy, setShowPolicy] = useState(false);
  const [now, setNow] = useState(0);

  const load = useCallback(async () => {
    const r = await partnerApi.health.get();
    if (r.ok) { setH(r.data); setErr(null); setNow(Date.now()); } else setErr(r.message);
  }, []);
  useEffect(() => { const t = setTimeout(() => { void load(); }, 0); return () => clearTimeout(t); }, [load]);

  if (loading || !me) return <StatsSkeleton count={4} />;
  if (!h) return err ? <Card className="p-5 text-sm text-rose-700">{err}</Card> : <StatsSkeleton count={4} />;

  const blockedStatus = ["suspended", "deactivated", "rejected"].includes(me.status);
  const s = h.stats;
  const standing = blockedStatus ? { label: STATUS_META[me.status].label, tone: "rose" as const, help: me.statusReason ?? STATUS_META[me.status].help } :
    s.activeStrikes === 0 ? { label: "Good standing", tone: "green" as const, help: "No active strikes. Keep it up." } :
    { label: `${s.activeStrikes} active ${s.activeStrikes === 1 ? "strike" : "strikes"}`, tone: s.activeStrikes === 1 ? "gold" as const : "rose" as const, help: `Strikes expire after ${h.rules.strikeDays} days. More strikes can lead to suspension.` };
  const minC = h.rules.appealMinChars;

  const submitAppeal = async () => {
    if (!appealFor) return;
    setBusy(true);
    const r = await partnerApi.health.appeal(appealFor.id, text.trim());
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    setAppealFor(null); setText("");
    toast("Appeal sent. A reviewer checks it and you see the decision here.", "success");
    void load();
  };

  const timeline = me.activity.slice(0, 25).map((a) => ({ title: a.message, time: `${fmtDateTime(a.at)}${a.actor ? ` · ${a.actor}` : ""}`, done: a.type === "created" || a.type === "status" }));

  return (
    <div className="space-y-6">
      <PageHeader title="Account health" subtitle="Your standing, with the reason for every action" />

      <Card className="flex flex-wrap items-center gap-4 p-5">
        <span className={`flex h-12 w-12 items-center justify-center rounded-full ${standing.tone === "green" ? "bg-emerald-500/15 text-emerald-700" : standing.tone === "gold" ? "bg-amber-500/15 text-amber-700" : "bg-rose-500/15 text-rose-700"}`}><HeartPulse size={22} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-lg font-semibold" style={{ color: "var(--a-fg)" }}>{standing.label}</p>
          <p className="text-sm" style={{ color: "var(--a-muted)" }}>{standing.help}</p>
        </div>
        {h.rules.policy ? <AdminButton variant="outline" onClick={() => setShowPolicy(true)}><Scale size={15} /> Read the policy</AdminButton> : null}
      </Card>

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={Gavel} value={s.activeStrikes} label="Active strikes" tone="rose" />
        <StatCard icon={AlertTriangle} value={s.warnings30d} label="Warnings (30 days)" tone="gold" />
        <StatCard icon={IndianRupee} value={rs(s.deducted30dPaise)} label="Penalties (30 days)" tone="royal" />
        <StatCard icon={Ban} value={s.blocked} label="Customers you blocked" tone="blue" />
      </div>

      <Card className="p-5">
        <p className="mb-3 font-semibold" style={{ color: "var(--a-fg)" }}>Strikes, penalties and warnings</p>
        {h.items.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>Nothing here. You have a clean record.</p> : (
          <ul className="space-y-3">
            {h.items.map((i) => {
              const expiresIn = i.expiresAt ? Math.ceil((Date.parse(i.expiresAt) - now) / DAY) : null;
              return (
                <li key={i.id} className="rounded-lg border p-4" style={{ borderColor: "var(--a-border)", opacity: i.active ? 1 : 0.7 }}>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={i.kind === "strike" ? "rose" : i.kind === "penalty" ? "royal" : "gold"}>{i.kind}</Badge>
                    <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{i.title}</p>
                    {i.kind === "penalty" && <span className={`text-sm font-medium ${i.active ? "text-rose-700" : "line-through"}`}>−{rs(i.amountPaise)}</span>}
                    {i.withdrawn && <Badge tone="green">Withdrawn</Badge>}
                    <span className="ml-auto text-xs" style={{ color: "var(--a-muted)" }}>{timeAgo(i.issuedAt)}</span>
                  </div>
                  <p className="mt-1 text-sm" style={{ color: "var(--a-muted)" }}>{i.detail}{i.sessionNumber && <> · <Link className="underline" href="/astrologer/sessions">{i.sessionNumber}</Link></>}</p>
                  {i.kind === "strike" && !i.withdrawn && expiresIn !== null && <p className="mt-1 text-xs" style={{ color: "var(--a-faint)" }}>{expiresIn > 0 ? `Expires in ${expiresIn} days` : "Expired"}</p>}
                  {i.withdrawn && <p className="mt-1 text-xs" style={{ color: "var(--a-muted)" }}>Withdrawn: {i.withdrawn.reason}</p>}
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {i.appeal && <Badge tone={i.appeal.status === "accepted" ? "green" : i.appeal.status === "rejected" ? "rose" : "blue"}>Appeal {i.appeal.status}</Badge>}
                    {i.appeal?.decision && <span className="text-xs" style={{ color: "var(--a-muted)" }}>{i.appeal.decision}</span>}
                    {i.canAppeal && <AdminButton variant="ghost" onClick={() => { setAppealFor(i); setText(""); }}><Scale size={15} /> Appeal (until {new Date(i.appealUntil!).toLocaleDateString("en-IN", { day: "numeric", month: "short" })})</AdminButton>}
                    {i.kind !== "warning" && !i.appeal && !i.canAppeal && !i.withdrawn && <span className="text-xs" style={{ color: "var(--a-faint)" }}>Appeal window ({h.rules.appealDays} days) has closed</span>}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <p className="mb-3 flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><FileWarning size={16} /> Complaints about you (90 days)</p>
          {h.complaints.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>No complaints.</p> : (
            <ul className="space-y-2 text-sm">
              {h.complaints.map((r, k) => (
                <li key={k} className="flex items-start justify-between gap-2">
                  <span><span style={{ color: "var(--a-fg)" }}>{r.reason || "Reported"}</span><span className="block text-xs" style={{ color: "var(--a-muted)" }}>{r.sessionNumber} · {fmtDateTime(r.at)}</span></span>
                  <Badge tone="gold">{r.source === "live" ? "live" : "session"}</Badge>
                </li>
              ))}
            </ul>
          )}
          <p className="mt-3 text-xs" style={{ color: "var(--a-faint)" }}>Customer names are hidden here. A complaint alone is not a strike; our team checks each one.</p>
        </Card>
        <Card className="p-5">
          <p className="mb-3 flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><ShieldCheck size={16} /> Reports you filed (90 days)</p>
          {h.filed.length === 0 ? <p className="text-sm" style={{ color: "var(--a-faint)" }}>None. Use Report inside a session if a customer misbehaves.</p> : (
            <ul className="space-y-2 text-sm">
              {h.filed.map((r, k) => (
                <li key={k}><span style={{ color: "var(--a-fg)" }}>{r.reason}</span><span className="block text-xs" style={{ color: "var(--a-muted)" }}>{r.sessionNumber} · {fmtDateTime(r.at)}</span></li>
              ))}
            </ul>
          )}
          {s.blocked > 0 && <Link href="/astrologer/blocked" className="mt-3 inline-block text-sm font-medium" style={{ color: "var(--a-gold)" }}>Manage blocked customers</Link>}
        </Card>
      </div>

      <Card className="p-5">
        <p className="mb-3 flex items-center gap-2 font-semibold" style={{ color: "var(--a-fg)" }}><CheckCircle2 size={16} /> Account timeline</p>
        {timeline.length ? <Timeline items={timeline} /> : <p className="text-sm" style={{ color: "var(--a-faint)" }}>No activity yet.</p>}
        <p className="mt-3 text-xs" style={{ color: "var(--a-faint)" }}>Every status change, KYC review, profile approval and admin action on your account is listed here with who did it.</p>
      </Card>

      <Modal open={!!appealFor} onClose={() => setAppealFor(null)} title="Appeal this decision" subtitle={appealFor?.title} size="md">
        <div className="space-y-4">
          <p className="text-sm" style={{ color: "var(--a-muted)" }}>Explain what happened and why you think it is wrong. A reviewer checks the session again. You can appeal each item once.</p>
          <AdminTextarea rows={5} value={text} onChange={(e) => setText(e.target.value.slice(0, 1000))} aria-label="Appeal" placeholder={`At least ${minC} characters`} />
          <p className="text-right text-xs" style={{ color: "var(--a-faint)" }}>{text.length}/1000</p>
          <AdminButton className="w-full" loading={busy} disabled={text.trim().length < minC} onClick={submitAppeal}>Send appeal</AdminButton>
        </div>
      </Modal>
      <Modal open={showPolicy} onClose={() => setShowPolicy(false)} title="Strike policy" size="md">
        <p className="whitespace-pre-wrap text-sm" style={{ color: "var(--a-fg)" }}>{h.rules.policy}</p>
      </Modal>
    </div>
  );
}
