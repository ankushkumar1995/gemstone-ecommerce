"use client";

/**
 * Admin: Ask AstroUnkle. Two tabs:
 *   Questions  numbers for the last 30 days, every question with its outcome,
 *              reported answers to check, review and delete.
 *   Settings   every rule: free questions, paid questions, daily cap, topics,
 *              refused topics and their replies, bad words, texts, AI tone.
 */
import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Flag, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import { AdminButton, AdminInput, AdminSelect, AdminTextarea, Badge, Card, ConfirmDialog, Drawer, Field, PageHeader, StatsSkeleton, Tabs, Toggle, useAdminToast } from "@/app/admin/_components";
import { askAdminApi, type AskAdminRow, type AskAdminStats, type AskSettings } from "@/lib/admin-astro-api";
import { CATEGORY_OPTIONS } from "@/modules/astrologers/astrologer.types";

type Tab = "questions" | "settings";
type Filter = "all" | "answered" | "blocked" | "abusive" | "crisis" | "unclear" | "failed" | "reported";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const rs = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const STATUS: Record<string, { label: string; tone: "green" | "gold" | "muted" | "rose" | "blue" | "royal" }> = {
  answered: { label: "Answered", tone: "green" }, blocked: { label: "Refused", tone: "gold" }, abusive: { label: "Bad words", tone: "rose" },
  crisis: { label: "Crisis help", tone: "royal" }, unclear: { label: "Unclear", tone: "muted" }, failed: { label: "No answer", tone: "rose" },
};
const REPORT: Record<string, string> = { wrong: "Wrong or not true", harmful: "Harmful or scary", offensive: "Offensive", not_relevant: "Not about my question", other: "Other" };

export function AskAdminView() {
  const [tab, setTab] = useState<Tab>("questions");
  return (
    <div className="space-y-6">
      <PageHeader title="Ask AstroUnkle" subtitle="One short AI answer from the customer's own birth chart, then a link to a real astrologer." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ value: "questions", label: "Questions" }, { value: "settings", label: "Settings" }]} />
      {tab === "questions" ? <Questions /> : <SettingsForm />}
    </div>
  );
}

/* ---------------- questions ---------------- */

function Questions() {
  const { toast } = useAdminToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [stats, setStats] = useState<AskAdminStats | null>(null);
  const [rows, setRows] = useState<AskAdminRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<AskAdminRow | null>(null);
  const [note, setNote] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await askAdminApi.list({ status: filter === "all" || filter === "reported" ? undefined : filter, reported: filter === "reported", before });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    if (r.data.stats) setStats(r.data.stats);
    setRows((cur) => (before && cur ? [...cur, ...r.data.rows] : r.data.rows));
    setNext(r.data.nextBefore);
  }, [filter, toast]);
  useEffect(() => { const x = setTimeout(() => { void load(); }, 0); return () => clearTimeout(x); }, [load]);

  const review = async (status: "ok" | "bad") => {
    if (!open) return;
    const r = await askAdminApi.review(open.id, status, note.trim());
    if (!r.ok) return toast(r.message, "error");
    toast(status === "ok" ? "Marked as fine" : "Marked as a bad answer", "success");
    setRows((cur) => cur?.map((x) => (x.id === r.data.id ? r.data : x)) ?? null);
    setOpen(r.data);
  };
  const remove = async () => {
    if (!open) return;
    const r = await askAdminApi.remove(open.id);
    setConfirmDel(false);
    if (!r.ok) return toast(r.message, "error");
    toast("Question deleted", "success");
    setRows((cur) => cur?.filter((x) => x.id !== open.id) ?? null);
    setOpen(null);
  };

  if (!stats || !rows) return <StatsSkeleton count={4} />;
  const s = stats;
  const refused = (s.byStatus.blocked ?? 0) + (s.byStatus.abusive ?? 0) + (s.byStatus.unclear ?? 0);
  const answered = s.byStatus.answered ?? 0;
  const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat k="Questions (30 days)" v={String(s.total)} sub={`${answered} answered, ${refused} refused`} />
        <Stat k="Answered today" v={String(s.today)} sub={s.dailyCap ? `Daily cap ${s.dailyCap}` : "No daily cap"} />
        <Stat k="Went to an astrologer" v={String(s.handoffs)} sub={`${pct(s.handoffs, answered)} of answers`} />
        <Stat k="Chat started within 24 h" v={String(s.chatsAfter)} sub={`${pct(s.chatsAfter, answered)} of answers`} />
        <Stat k="Free / paid" v={`${s.free} / ${s.paid}`} sub={s.paidPaise ? `${rs(s.paidPaise)} collected` : "No paid questions"} />
        <Stat k="AI cost (estimate)" v={rs(s.estCostPaise)} sub={`Avg answer time ${(s.avgMs / 1000).toFixed(1)} s`} />
        <Stat k="Crisis help shown" v={String(s.byStatus.crisis ?? 0)} sub="Self-harm words, helpline shown" />
        <Stat k="Reports to check" v={String(s.reportsOpen)} sub={`${s.byStatus.failed ?? 0} questions got no answer`} />
      </div>
      {Object.keys(s.byReason).length > 0 && (
        <Card className="space-y-2 p-4">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Why questions were refused (30 days)</p>
          <div className="flex flex-wrap gap-2">{Object.entries(s.byReason).sort((a, b) => b[1] - a[1]).map(([k, n]) => <Badge key={k} tone="muted">{k}: {n}</Badge>)}</div>
          <p className="pt-2 text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Topics asked</p>
          <div className="flex flex-wrap gap-2">{Object.entries(s.byTopic).sort((a, b) => b[1] - a[1]).map(([k, n]) => <Badge key={k} tone="blue">{k}: {n}</Badge>)}</div>
        </Card>
      )}
      <Tabs<Filter> variant="pills" value={filter} onChange={setFilter} tabs={[
        { value: "all", label: "All" }, { value: "answered", label: "Answered" }, { value: "blocked", label: "Refused" }, { value: "abusive", label: "Bad words" },
        { value: "crisis", label: "Crisis" }, { value: "unclear", label: "Unclear" }, { value: "failed", label: "No answer" }, { value: "reported", label: "Reported", count: s.reportsOpen || undefined },
      ]} />
      {rows.length === 0 ? (
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>No questions here yet.</p></Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[860px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                <th className="px-4 py-3">Question</th><th className="px-4 py-3">Topic</th><th className="px-4 py-3">Outcome</th><th className="px-4 py-3">Paid</th><th className="px-4 py-3">When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b align-top hover:bg-black/[0.02]" style={{ borderColor: "var(--a-border)" }} onClick={() => { setOpen(r); setNote(r.review?.note ?? ""); }}>
                  <td className="max-w-[420px] px-4 py-3">
                    <p className="font-medium" style={{ color: "var(--a-fg)" }}>{r.question || <span style={{ color: "var(--a-faint)" }}>(text not kept)</span>}</p>
                    {r.answer ? <p className="line-clamp-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.answer.headline}</p> : r.reply ? <p className="line-clamp-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.reply}</p> : null}
                    {r.report && <p className="mt-1 flex items-center gap-1 text-xs text-rose-600"><Flag size={12} /> Reported: {REPORT[r.report.reason] ?? r.report.reason}{r.review ? ` (checked: ${r.review.status})` : ""}</p>}
                  </td>
                  <td className="px-4 py-3 text-xs">{r.topic}</td>
                  <td className="px-4 py-3"><Badge tone={STATUS[r.status]?.tone ?? "muted"}>{STATUS[r.status]?.label ?? r.status}</Badge>{r.reason && r.status !== "answered" ? <p className="mt-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.reason}</p> : null}</td>
                  <td className="px-4 py-3 text-xs">{r.billing === "paid" ? rs(r.paidPaise) : r.billing === "free" ? "Free" : "-"}</td>
                  <td className="px-4 py-3 text-xs">{when(r.createdAt)}{r.handoff ? <p className="text-emerald-600">Tapped an astrologer</p> : null}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="p-3 text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </Card>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title="Question" subtitle={open ? `${when(open.createdAt)} · ${open.topic}` : ""}
        footer={open ? <div className="flex flex-wrap justify-between gap-2">
          <AdminButton variant="danger" onClick={() => setConfirmDel(true)}><Trash2 size={14} /> Delete</AdminButton>
          <div className="flex gap-2"><AdminButton variant="outline" onClick={() => review("bad")}>Bad answer</AdminButton><AdminButton onClick={() => review("ok")}>Answer is fine</AdminButton></div>
        </div> : null}>
        {open && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2"><Badge tone={STATUS[open.status]?.tone ?? "muted"}>{STATUS[open.status]?.label ?? open.status}</Badge>{open.reason ? <Badge tone="muted">{open.reason}</Badge> : null}<Badge tone="muted">{open.billing === "paid" ? rs(open.paidPaise) : open.billing}</Badge><Badge tone="muted">{(open.ms / 1000).toFixed(1)} s</Badge></div>
            <div><p className="text-xs uppercase" style={{ color: "var(--a-muted)" }}>Customer</p><Link href={`/admin/customers/${open.customerId}`} className="font-mono text-xs hover:underline">{open.customerId}</Link></div>
            <div><p className="text-xs uppercase" style={{ color: "var(--a-muted)" }}>Question</p><p style={{ color: "var(--a-fg)" }}>{open.question || "(text not kept)"}</p></div>
            {open.answer ? (
              <div className="space-y-2 rounded-lg border p-3" style={{ borderColor: "var(--a-border)" }}>
                <p className="font-semibold" style={{ color: "var(--a-fg)" }}>{open.answer.headline}</p>
                <p className="whitespace-pre-wrap">{open.answer.reading}</p>
                {open.answer.timing && <p><b>Timing:</b> {open.answer.timing}</p>}
                {open.answer.remedy && <p><b>Remedy:</b> {open.answer.remedy}</p>}
                <p><b>Why an astrologer:</b> {open.answer.whyAstrologer}</p>
                {open.answer.followUps.length > 0 && <p><b>Next questions:</b> {open.answer.followUps.join(" · ")}</p>}
              </div>
            ) : open.reply ? <div><p className="text-xs uppercase" style={{ color: "var(--a-muted)" }}>Reply shown</p><p>{open.reply}</p></div> : null}
            {open.report && <Card className="border-rose-200 bg-rose-50 p-3 text-rose-900"><p className="font-semibold">Reported: {REPORT[open.report.reason] ?? open.report.reason}</p>{open.report.note ? <p>{open.report.note}</p> : null}<p className="text-xs">{when(open.report.at)}</p></Card>}
            {open.review && <p className="text-xs" style={{ color: "var(--a-muted)" }}>Checked by {open.review.by}: {open.review.status === "ok" ? "fine" : "bad answer"}{open.review.note ? `, "${open.review.note}"` : ""} ({when(open.review.at)})</p>}
            <Field label="Review note (optional)"><AdminInput value={note} maxLength={300} onChange={(e) => setNote(e.target.value)} placeholder="What was wrong, what to change in the rules" /></Field>
          </div>
        )}
      </Drawer>
      <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} onConfirm={remove} title="Delete this question?" message="It is removed for good. The customer's free-question count does not change." confirmLabel="Delete" danger />
    </div>
  );
}

function Stat({ k, v, sub }: { k: string; v: string; sub?: string }) {
  return (
    <Card className="p-4">
      <p className="text-xs" style={{ color: "var(--a-muted)" }}>{k}</p>
      <p className="mt-1 text-2xl font-semibold" style={{ color: "var(--a-fg)" }}>{v}</p>
      {sub && <p className="mt-1 text-xs" style={{ color: "var(--a-faint)" }}>{sub}</p>}
    </Card>
  );
}

/* ---------------- settings ---------------- */

function Num({ label, hint, value, onChange, step = 1 }: { label: string; hint?: string; value: number; onChange: (n: number) => void; step?: number }) {
  return <Field label={label} hint={hint}><AdminInput type="number" step={step} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} /></Field>;
}
const Section = ({ title, hint, children, action }: { title: string; hint?: string; children: React.ReactNode; action?: React.ReactNode }) => (
  <Card className="space-y-4 p-5">
    <div className="flex items-start justify-between gap-3">
      <div><p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{title}</p>{hint && <p className="mt-0.5 text-xs" style={{ color: "var(--a-muted)" }}>{hint}</p>}</div>
      {action}
    </div>
    {children}
  </Card>
);
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_|_$/g, "").slice(0, 30);

function SettingsForm() {
  const { toast } = useAdminToast();
  const [s, setS] = useState<AskSettings | null>(null);
  const [defaults, setDefaults] = useState<AskSettings | null>(null);
  const [aiOk, setAiOk] = useState(true);
  const [words, setWords] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void askAdminApi.settings().then((r) => {
      if (!live) return;
      if (!r.ok) return toast(r.message, "error");
      setS(r.data.settings); setDefaults(r.data.defaults); setAiOk(r.data.aiConfigured); setWords(r.data.settings.blockedWords.join("\n"));
    });
    return () => { live = false; };
  }, [toast]);
  if (!s || !defaults) return <StatsSkeleton count={3} />;
  const set = <K extends keyof AskSettings>(k: K, v: AskSettings[K]) => setS({ ...s, [k]: v });

  const save = async () => {
    setSaving(true);
    const { updatedAt: _u, ...rest } = s;
    void _u;
    const r = await askAdminApi.saveSettings({ ...rest, blockedWords: words.split(/[\n,]/).map((w) => w.trim()).filter(Boolean) });
    setSaving(false);
    if (r.ok) { setS(r.data); setWords(r.data.blockedWords.join("\n")); toast("Ask AstroUnkle settings saved", "success"); } else toast(r.message, "error");
  };
  const topic = (i: number, p: Partial<AskSettings["topics"][number]>) => set("topics", s.topics.map((t, j) => (j === i ? { ...t, ...p } : t)));
  const blocked = (i: number, p: Partial<AskSettings["blockedTopics"][number]>) => set("blockedTopics", s.blockedTopics.map((t, j) => (j === i ? { ...t, ...p } : t)));
  const saveBtn = <AdminButton onClick={save} disabled={saving}>{saving ? "Saving…" : "Save settings"}</AdminButton>;

  return (
    <div className="space-y-6">
      <div className="flex justify-end">{saveBtn}</div>
      {!aiOk && <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">GEMINI_API_KEY is not set on this server, so Ask AstroUnkle is hidden in the app. Add the key in the server environment and redeploy.</Card>}

      <Section title="On / off">
        <Toggle checked={s.enabled} onChange={(v) => set("enabled", v)} label="Show Ask AstroUnkle in the app" />
      </Section>

      <Section title="Free and paid questions" hint="Free questions are counted per account AND per phone, so new accounts on one phone do not get more. Refused or failed questions never count.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Free questions" hint="0 = no free question" value={s.freeQuestions} onChange={(n) => set("freeQuestions", n)} />
          <Field label="Free questions renew"><AdminSelect value={s.freePeriod} onChange={(e) => set("freePeriod", e.target.value as AskSettings["freePeriod"])}>
            <option value="lifetime">Never (once per account)</option><option value="day">Every day</option><option value="week">Every week (Monday)</option><option value="month">Every month</option>
          </AdminSelect></Field>
          <Field label="After the free ones"><AdminSelect value={s.afterFree} onChange={(e) => set("afterFree", e.target.value as AskSettings["afterFree"])}>
            <option value="astrologer">Only talk to an astrologer</option><option value="paid">Paid AI questions from the wallet</option>
          </AdminSelect></Field>
          {s.afterFree === "paid" && <>
            <Num label="Price per paid question (₹)" value={s.paidPricePaise / 100} step={1} onChange={(n) => set("paidPricePaise", Math.round(n * 100))} />
            <Num label="Paid questions per person per day" value={s.paidPerDay} onChange={(n) => set("paidPerDay", n)} />
          </>}
          <Num label="Answers per day, everyone (cap)" hint="Cost guard. 0 = no cap" value={s.dailyGlobalCap} onChange={(n) => set("dailyGlobalCap", n)} />
          <Num label="Questions per person in 10 minutes" hint="Burst guard, any outcome" value={s.burstPer10Min} onChange={(n) => set("burstPer10Min", n)} />
          <Num label="AI cost per answer (₹, for the report)" value={s.costPerAnswerPaise / 100} step={0.1} onChange={(n) => set("costPerAnswerPaise", Math.round(n * 100))} />
        </div>
      </Section>

      <Section title="Question and answer">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Shortest question (characters)" value={s.minChars} onChange={(n) => set("minChars", n)} />
          <Num label="Longest question (characters)" value={s.maxChars} onChange={(n) => set("maxChars", n)} />
          <Field label="Answer length"><AdminSelect value={s.answerLength} onChange={(e) => set("answerLength", e.target.value as AskSettings["answerLength"])}>
            <option value="short">Short (60-90 words)</option><option value="medium">Medium (110-160 words)</option>
          </AdminSelect></Field>
          <Field label="Answer language"><AdminSelect value={s.language} onChange={(e) => set("language", e.target.value as AskSettings["language"])}>
            <option value="auto">Same as the question</option><option value="en">Always English</option><option value="hi">Always Hindi</option><option value="hinglish">Always Hinglish</option>
          </AdminSelect></Field>
          <Num label="Astrologers shown under the answer" hint="0 to 5" value={s.showAstrologers} onChange={(n) => set("showAstrologers", n)} />
          <Num label="Keep questions (days)" hint="For history and reports. 0 = 1 day. Reported ones stay until checked" value={s.storeDays} onChange={(n) => set("storeDays", n)} />
        </div>
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.requireBirthDetails} onChange={(v) => set("requireBirthDetails", v)} label="Ask for birth details first" />
          <Toggle checked={s.handoffPrefill} onChange={(v) => set("handoffPrefill", v)} label="Put the question into the astrologer chat request" />
        </div>
      </Section>

      <Section title="Texts in the app">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Note under every answer"><AdminTextarea rows={2} maxLength={300} value={s.disclaimer} onChange={(e) => set("disclaimer", e.target.value)} /></Field>
          <Field label="Astrologer button text"><AdminInput maxLength={100} value={s.ctaText} onChange={(e) => set("ctaText", e.target.value)} /></Field>
          <Field label="Reply when the question is not clear"><AdminTextarea rows={2} maxLength={300} value={s.unclearReply} onChange={(e) => set("unclearReply", e.target.value)} /></Field>
          <Field label="Crisis message (self-harm words)" hint="Shown instead of an answer, with the helpline"><AdminTextarea rows={3} maxLength={500} value={s.crisisMessage} onChange={(e) => set("crisisMessage", e.target.value)} /></Field>
          <Field label="Crisis helpline number"><AdminInput maxLength={30} value={s.crisisHelpline} onChange={(e) => set("crisisHelpline", e.target.value)} /></Field>
        </div>
      </Section>

      <Section title="Topics" hint="Chips the customer picks. The astrologer category decides which astrologers are shown under the answer."
        action={<div className="flex gap-2">
          <AdminButton variant="outline" onClick={() => set("topics", defaults.topics)}><RotateCcw size={14} /> Default</AdminButton>
          <AdminButton variant="outline" onClick={() => set("topics", [...s.topics, { id: `topic_${s.topics.length + 1}`, label: "", category: "", example: "", enabled: true }])}><Plus size={14} /> Add</AdminButton>
        </div>}>
        <div className="space-y-3">
          {s.topics.map((t, i) => (
            <div key={i} className="grid items-end gap-3 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_2fr_auto_auto]" style={{ borderColor: "var(--a-border)" }}>
              <Field label="Name"><AdminInput value={t.label} maxLength={40} onChange={(e) => topic(i, { label: e.target.value, ...(defaults.topics.some((d) => d.id === t.id) ? {} : { id: slug(e.target.value) || t.id }) })} /></Field>
              <Field label="Astrologer category"><AdminSelect value={t.category} onChange={(e) => topic(i, { category: e.target.value })}>
                <option value="">Any</option>{CATEGORY_OPTIONS.map((c) => <option key={c} value={c}>{c}</option>)}
              </AdminSelect></Field>
              <Field label="Example question"><AdminInput value={t.example} maxLength={160} onChange={(e) => topic(i, { example: e.target.value })} /></Field>
              <Toggle checked={t.enabled} onChange={(v) => topic(i, { enabled: v })} label="On" />
              <AdminButton variant="ghost" onClick={() => set("topics", s.topics.filter((_, j) => j !== i))} aria-label="Remove topic"><Trash2 size={15} /></AdminButton>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Refused questions" hint="The AI checks every question against these. A refused question gets the reply below and does not use a free question or money. Write the rule plainly, it is what the AI reads."
        action={<div className="flex gap-2">
          <AdminButton variant="outline" onClick={() => set("blockedTopics", defaults.blockedTopics)}><RotateCcw size={14} /> Default</AdminButton>
          <AdminButton variant="outline" onClick={() => set("blockedTopics", [...s.blockedTopics, { id: `custom_${s.blockedTopics.length + 1}`, label: "", rule: "", reply: "", enabled: true }])}><Plus size={14} /> Add</AdminButton>
        </div>}>
        <div className="space-y-3">
          {s.blockedTopics.map((b, i) => (
            <div key={i} className="space-y-3 rounded-lg border p-3" style={{ borderColor: "var(--a-border)" }}>
              <div className="flex flex-wrap items-end gap-3">
                <div className="min-w-[220px] flex-1"><Field label="Name"><AdminInput value={b.label} maxLength={60} onChange={(e) => blocked(i, { label: e.target.value, ...(defaults.blockedTopics.some((d) => d.id === b.id) ? {} : { id: slug(e.target.value) || b.id }) })} /></Field></div>
                <Toggle checked={b.enabled} onChange={(v) => blocked(i, { enabled: v })} label="Refuse" />
                {b.id !== "off_topic" && <AdminButton variant="ghost" onClick={() => set("blockedTopics", s.blockedTopics.filter((_, j) => j !== i))} aria-label="Remove"><Trash2 size={15} /></AdminButton>}
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <Field label="Rule (what the AI should refuse)"><AdminTextarea rows={3} maxLength={500} value={b.rule} onChange={(e) => blocked(i, { rule: e.target.value })} /></Field>
                <Field label="Reply shown to the customer"><AdminTextarea rows={3} maxLength={300} value={b.reply} onChange={(e) => blocked(i, { reply: e.target.value })} /></Field>
              </div>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Bad words" hint="One per line, any language. Added to the built-in Hindi, Hinglish and English list, which also catches tricks like f@ck or m a d a r. A question with these is refused, and 3 in a day pause the person for the day.">
        <AdminTextarea rows={6} value={words} onChange={(e) => setWords(e.target.value)} />
      </Section>

      <Section title="AI tone (optional)" hint="Extra guidance for how answers sound, for example: 'Mention Hanuman Chalisa for Saturn remedies'. It cannot switch off the safety rules.">
        <AdminTextarea rows={4} maxLength={1500} value={s.extraInstructions} onChange={(e) => set("extraInstructions", e.target.value)} />
      </Section>

      <div className="flex justify-end">{saveBtn}</div>
    </div>
  );
}
