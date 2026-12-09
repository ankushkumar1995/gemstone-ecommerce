"use client";

/**
 * Free follow-ups. After a paid session the customer may ask ONE short free
 * question within your window. You reply once within the reply time:
 *   • a reply is final, contact details are masked
 *   • no reply by the deadline → missed (counts against your response rate)
 *   • "Needs a paid session" sends a polite note and a book button, and does
 *     not count against you
 * Data and rules come from the server (admin Program settings → Free follow-ups).
 */

import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Clock, MessageSquareReply, Ticket, TimerOff } from "lucide-react";
import { AdminButton, AdminSelect, AdminTextarea, Badge, Card, Field, Modal, PageHeader, StatCard, StatsSkeleton, Tabs, Toggle, useAdminToast } from "@/app/admin/_components";
import { partnerApi, type FollowUpPrefs, type FollowUpSettings, type PartnerFollowUpView } from "@/lib/astrologer-api";
import { usePartner } from "../../_components/partner-context";
import { maskContacts, timeAgo } from "../../_components/demo";

const H = 3_600_000;
type Tab = "pending" | "done" | "expired";
type Counts = { pending: number; answered: number; expired: number; needsSession: number };

export default function FollowUpsPage() {
  const { me, loading } = usePartner();
  const { toast } = useAdminToast();
  const [tab, setTab] = useState<Tab>("pending");
  const [items, setItems] = useState<PartnerFollowUpView[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [counts, setCounts] = useState<Counts | null>(null);
  const [rate, setRate] = useState<number | null>(null);
  const [prefs, setPrefs] = useState<FollowUpPrefs | null>(null);
  const [rules, setRules] = useState<FollowUpSettings | null>(null);
  const [now, setNow] = useState(0);
  const [replyFor, setReplyFor] = useState<PartnerFollowUpView | null>(null);
  const [reply, setReply] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const approved = me?.status === "approved";

  const load = useCallback(async (before?: string) => {
    const r = await partnerApi.followUps.list(tab, before);
    if (!r.ok) return toast(r.message, "error");
    setItems((cur) => (before && cur ? [...cur, ...r.data.items] : r.data.items));
    setNext(r.data.nextBefore); setCounts(r.data.counts); setRate(r.data.ratePct); setNow(Date.now());
  }, [tab, toast]);

  useEffect(() => {
    if (!approved) return;
    const t = setTimeout(() => { void load(); }, 0);
    const i = setInterval(() => { if (document.visibilityState === "visible") void load(); }, 60_000);
    return () => { clearTimeout(t); clearInterval(i); };
  }, [approved, load]);
  useEffect(() => {
    if (!approved) return;
    let alive = true;
    void partnerApi.followUps.prefs().then((r) => { if (alive && r.ok) { setPrefs(r.data.prefs); setRules(r.data.rules); } });
    return () => { alive = false; };
  }, [approved]);

  if (loading || !me) return <StatsSkeleton count={3} />;
  if (!approved) return (<div className="space-y-6"><PageHeader title="Free follow-ups" subtitle="One free question per paid session." /><Card className="p-5 text-sm" style={{ color: "var(--a-muted)" }}>Follow-ups start once your profile is approved.</Card></div>);
  if (!items || !counts) return <StatsSkeleton count={3} />;

  const savePrefs = async (p: Partial<FollowUpPrefs>) => {
    const r = await partnerApi.followUps.savePrefs(p);
    if (!r.ok) return toast(r.message, "error");
    setPrefs(r.data.prefs);
    toast("Saved", "success");
  };
  const send = async (f: PartnerFollowUpView, needsSession: boolean) => {
    setBusy(true);
    const r = needsSession ? await partnerApi.followUps.needsSession(f.id) : await partnerApi.followUps.reply(f.id, reply.trim());
    setBusy(false);
    if (!r.ok) { toast(r.message, "error"); void load(); return; }
    setReplyFor(null); setReply(""); setConfirm(false);
    toast(needsSession ? `${f.customer} was asked to book a session` : `Reply sent to ${f.customer}`, "success");
    void load();
  };

  const minC = rules?.replyMinChars ?? 10;
  const maxC = rules?.replyMaxChars ?? 500;
  const clean = maskContacts(reply.trim());
  const valid = clean.length >= minC && clean.length <= maxC;
  const off = rules && !rules.enabled;

  return (
    <div className="space-y-6">
      <PageHeader title="Free follow-ups" subtitle={`One free question per paid session. Reply within ${rules?.replyHours ?? 24} hours.`} />

      <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
        <StatCard icon={Clock} value={counts.pending} label="Waiting for you" tone="gold" />
        <StatCard icon={CheckCircle2} value={counts.answered} label="Answered (90 days)" tone="green" />
        <StatCard icon={TimerOff} value={counts.expired} label="Missed (90 days)" tone="rose" />
        <StatCard icon={Ticket} value={rate === null ? "–" : `${rate}%`} label="Follow-up response rate" tone="blue" />
      </div>

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <Card className="p-0">
          <div className="px-2"><Tabs tabs={[{ value: "pending", label: "Waiting", count: counts.pending || undefined }, { value: "done", label: "Answered" }, { value: "expired", label: "Missed" }]} value={tab} onChange={(v) => { setTab(v); setItems(null); }} /></div>
          <ul className="divide-y" style={{ borderColor: "var(--a-border)" }}>
            {items.length === 0 && <li className="py-12 text-center text-sm" style={{ color: "var(--a-faint)" }}>{tab === "pending" ? "No questions waiting." : "Nothing here."}</li>}
            {items.map((f) => {
              const left = Date.parse(f.replyBy) - now;
              const hoursLeft = Math.max(0, Math.floor(left / H));
              return (
                <li key={f.id} className="space-y-2 px-5 py-4">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{f.customer}</p>
                    <span className="text-xs" style={{ color: "var(--a-muted)" }}>after {f.sessionNumber} · asked {timeAgo(f.askedAt)}</span>
                    {f.status === "pending" && <Badge tone={hoursLeft < 2 ? "rose" : "gold"}>{hoursLeft < 1 ? "Under 1 hour left" : `${hoursLeft} h left`}</Badge>}
                    {f.status === "needs_session" && <Badge tone="blue">Asked to book a session</Badge>}
                    {f.status === "expired" && <Badge tone="rose">Missed</Badge>}
                  </div>
                  <p className="text-sm" style={{ color: "var(--a-fg)" }}>&ldquo;{f.question}&rdquo;</p>
                  {f.reply && <p className="rounded-lg px-3 py-2 text-sm" style={{ background: "var(--a-surface-2)", color: "var(--a-fg)" }}><span className="block text-[11px] font-semibold" style={{ color: "var(--a-gold)" }}>Your reply · {f.repliedAt ? timeAgo(f.repliedAt) : ""}</span>{f.reply}</p>}
                  {f.status === "pending" && left > 0 && (
                    <div className="flex flex-wrap gap-2">
                      <AdminButton onClick={() => { setReplyFor(f); setReply(""); setConfirm(false); }}><MessageSquareReply size={15} /> Reply</AdminButton>
                      <AdminButton variant="ghost" loading={busy} onClick={() => send(f, true)}>Needs a paid session</AdminButton>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
          {next && <div className="p-3 text-center"><AdminButton variant="outline" onClick={() => load(next)}>Load more</AdminButton></div>}
        </Card>

        <Card className="space-y-4 p-5">
          <p className="font-semibold" style={{ color: "var(--a-fg)" }}>Follow-up settings</p>
          {off ? <p className="text-sm" style={{ color: "var(--a-muted)" }}>Free follow-ups are turned off for everyone by AstroUnkle right now.</p> : prefs ? (
            <>
              <Toggle checked={prefs.offer} onChange={(v) => savePrefs({ offer: v })} label="Offer a free follow-up after paid sessions" />
              <Field label="Customer can ask within" hint="Counted from the end of the session">
                <AdminSelect value={prefs.windowHours} onChange={(e) => savePrefs({ windowHours: Number(e.target.value) as 24 | 48 | 72 })} disabled={!prefs.offer}>
                  <option value={24}>24 hours</option><option value={48}>48 hours</option><option value={72}>72 hours</option>
                </AdminSelect>
              </Field>
              <p className="text-xs" style={{ color: "var(--a-muted)" }}>Only sessions with at least {rules?.minPaidMinutes ?? 1} paid minutes get a follow-up. Turning this off does not affect questions already asked.</p>
            </>
          ) : <StatsSkeleton count={1} />}
        </Card>
      </div>

      <Modal open={!!replyFor} onClose={() => setReplyFor(null)} title={replyFor ? `Reply to ${replyFor.customer}` : ""} subtitle="You can reply only once, so keep it complete." size="md">
        {replyFor && (
          <div className="space-y-4">
            <p className="rounded-lg px-3 py-2 text-sm" style={{ background: "var(--a-surface-2)", color: "var(--a-fg)" }}>&ldquo;{replyFor.question}&rdquo;</p>
            <AdminTextarea rows={5} value={reply} onChange={(e) => { setReply(e.target.value.slice(0, maxC)); setConfirm(false); }} aria-label="Your reply" placeholder={`Write a clear answer (${minC} to ${maxC} characters)`} />
            <div className="flex justify-between text-xs" style={{ color: "var(--a-faint)" }}>
              <span>{clean !== reply.trim() && reply.trim() ? "Contact details will be hidden." : ""}</span><span>{reply.length}/{maxC}</span>
            </div>
            {confirm ? (
              <div className="grid grid-cols-2 gap-2">
                <AdminButton variant="ghost" onClick={() => setConfirm(false)}>Edit</AdminButton>
                <AdminButton loading={busy} onClick={() => send(replyFor, false)}>Send now</AdminButton>
              </div>
            ) : (
              <AdminButton className="w-full" disabled={!valid} onClick={() => setConfirm(true)}>Review and send</AdminButton>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
