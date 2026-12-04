"use client";

/**
 * Admin: Dream Meaning (Sapno ka matlab). Two tabs:
 *   Dreams    numbers for the last 30 days (outcomes, shubh / mixed / care,
 *             the symbols people dream of most), every dream with its reading,
 *             reported readings to check, delete.
 *   Settings  on / off, free readings per day, daily cap, limits, chart link,
 *             models, texts, AI tone.
 */
import { useCallback, useEffect, useState } from "react";
import { Flag, RefreshCw, Trash2 } from "lucide-react";
import { AdminButton, AdminInput, AdminTextarea, Badge, Card, ConfirmDialog, Drawer, Field, PageHeader, StatsSkeleton, Tabs, Toggle, useAdminToast } from "@/app/admin/_components";
import { dreamAdminApi, type DreamAdminRow, type DreamAdminStats, type DreamSettings } from "@/lib/admin-astro-api";

type Tab = "dreams" | "settings";
type Filter = "all" | "answered" | "not_dream" | "unclear" | "abusive" | "crisis" | "failed" | "reported";
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const rs = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const STATUS: Record<string, { label: string; tone: "green" | "gold" | "muted" | "rose" | "blue" | "royal" }> = {
  answered: { label: "Read", tone: "green" }, not_dream: { label: "Not a dream", tone: "gold" }, unclear: { label: "Unclear", tone: "muted" },
  abusive: { label: "Bad words", tone: "rose" }, contact: { label: "Contact shared", tone: "rose" }, crisis: { label: "Crisis help", tone: "royal" }, failed: { label: "No reading", tone: "rose" },
};
const PHAL: Record<string, { label: string; tone: "green" | "gold" | "rose" }> = { shubh: { label: "Shubh", tone: "green" }, mishrit: { label: "Mixed", tone: "gold" }, savdhani: { label: "Take care", tone: "rose" } };
const REPORT: Record<string, string> = { wrong: "Wrong or not true", harmful: "Harmful or scary", offensive: "Offensive", not_relevant: "Not about my dream", other: "Other" };

export function DreamAdminView() {
  const [tab, setTab] = useState<Tab>("dreams");
  return (
    <div className="space-y-6">
      <PageHeader title="Dream Meaning" subtitle="Sapno ka matlab: Swapna Shastra, the mind and the customer's own chart, written by the AI and checked before it is shown." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ value: "dreams", label: "Dreams" }, { value: "settings", label: "Settings" }]} />
      {tab === "dreams" ? <Dreams /> : <SettingsForm />}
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

function Dreams() {
  const { toast } = useAdminToast();
  const [filter, setFilter] = useState<Filter>("all");
  const [stats, setStats] = useState<DreamAdminStats | null>(null);
  const [rows, setRows] = useState<DreamAdminRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState<DreamAdminRow | null>(null);
  const [note, setNote] = useState("");
  const [confirmDel, setConfirmDel] = useState(false);

  const load = useCallback(async (before?: string) => {
    setBusy(true);
    const r = await dreamAdminApi.list({ status: filter === "all" || filter === "reported" ? undefined : filter, reported: filter === "reported", before });
    setBusy(false);
    if (!r.ok) return toast(r.message, "error");
    if (r.data.stats) setStats(r.data.stats);
    setRows((cur) => (before && cur ? [...cur, ...r.data.rows] : r.data.rows));
    setNext(r.data.nextBefore);
  }, [filter, toast]);
  useEffect(() => { const x = setTimeout(() => { void load(); }, 0); return () => clearTimeout(x); }, [load]);

  const review = async (status: "ok" | "bad") => {
    if (!open) return;
    const r = await dreamAdminApi.review(open.id, status, note.trim());
    if (!r.ok) return toast(r.message, "error");
    toast(status === "ok" ? "Marked as fine" : "Marked as a bad reading", "success");
    const upd = { ...open, review: { status, note: note.trim(), by: "you", at: new Date().toISOString() } };
    setRows((cur) => cur?.map((x) => (x.id === open.id ? upd : x)) ?? null);
    setOpen(upd);
  };
  const remove = async () => {
    if (!open) return;
    const r = await dreamAdminApi.remove(open.id);
    setConfirmDel(false);
    if (!r.ok) return toast(r.message, "error");
    toast("Dream deleted", "success");
    setRows((cur) => cur?.filter((x) => x.id !== open.id) ?? null);
    setOpen(null);
  };

  if (!stats || !rows) return <StatsSkeleton count={4} />;
  const s = stats;
  const read = s.byStatus.answered ?? 0;
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton></div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat k="Dreams (30 days)" v={String(s.total)} sub={`${read} read, ${(s.byStatus.not_dream ?? 0) + (s.byStatus.unclear ?? 0)} not a dream or unclear`} />
        <Stat k="Read today" v={String(s.today)} sub={s.dailyCap ? `Daily cap ${s.dailyCap}` : "No daily cap"} />
        <Stat k="Shubh / mixed / take care" v={`${s.byPhal.shubh ?? 0} / ${s.byPhal.mishrit ?? 0} / ${s.byPhal.savdhani ?? 0}`} />
        <Stat k="AI cost (estimate)" v={rs(s.estCostPaise)} sub={`Average ${(s.avgMs / 1000).toFixed(1)} s per reading`} />
        <Stat k="Crisis help shown" v={String(s.byStatus.crisis ?? 0)} sub="Self-harm words, helpline shown" />
        <Stat k="No reading (AI down)" v={String(s.byStatus.failed ?? 0)} sub="Nothing was used up" />
        <Stat k="Reports to check" v={String(s.reportsOpen)} />
        <Stat k="Bad words / contacts" v={`${s.byStatus.abusive ?? 0} / ${s.byStatus.contact ?? 0}`} />
      </div>
      {s.topSymbols.length > 0 && (
        <Card className="space-y-2 p-4">
          <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>What people dream of most (30 days)</p>
          <div className="flex flex-wrap gap-2">{s.topSymbols.map((x) => <Badge key={x.key} tone="blue">{x.key.replace(/_/g, " ")}: {x.n}</Badge>)}</div>
        </Card>
      )}
      <Tabs<Filter> variant="pills" value={filter} onChange={setFilter} tabs={[
        { value: "all", label: "All" }, { value: "answered", label: "Read" }, { value: "not_dream", label: "Not a dream" }, { value: "unclear", label: "Unclear" },
        { value: "abusive", label: "Bad words" }, { value: "crisis", label: "Crisis" }, { value: "failed", label: "No reading" }, { value: "reported", label: "Reported", count: s.reportsOpen || undefined },
      ]} />
      {rows.length === 0 ? (
        <Card className="py-12 text-center"><p className="text-sm" style={{ color: "var(--a-muted)" }}>No dreams here yet.</p></Card>
      ) : (
        <Card className="overflow-x-auto p-0">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
                <th className="px-4 py-3">Dream</th><th className="px-4 py-3">Outcome</th><th className="px-4 py-3">Seen</th><th className="px-4 py-3">When</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="cursor-pointer border-b align-top hover:bg-black/[0.02]" style={{ borderColor: "var(--a-border)" }} onClick={() => { setOpen(r); setNote(r.review?.note ?? ""); }}>
                  <td className="max-w-[440px] px-4 py-3">
                    <p className="line-clamp-2 font-medium" style={{ color: "var(--a-fg)" }}>{r.text}</p>
                    {r.reading ? <p className="line-clamp-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.reading.title}</p> : r.reply ? <p className="line-clamp-1 text-xs" style={{ color: "var(--a-muted)" }}>{r.reply}</p> : null}
                    {r.report && <p className="mt-1 flex items-center gap-1 text-xs text-rose-600"><Flag size={12} /> Reported: {REPORT[r.report.reason] ?? r.report.reason}{r.review ? ` (checked: ${r.review.status})` : ""}</p>}
                  </td>
                  <td className="px-4 py-3"><Badge tone={STATUS[r.status]?.tone ?? "muted"}>{STATUS[r.status]?.label ?? r.status}</Badge>{r.reading ? <div className="mt-1"><Badge tone={PHAL[r.reading.phal]?.tone ?? "gold"}>{PHAL[r.reading.phal]?.label}</Badge></div> : null}</td>
                  <td className="px-4 py-3 text-xs">{r.whenLabel}{r.chartUsed ? <p className="text-emerald-600">Chart used</p> : null}</td>
                  <td className="px-4 py-3 text-xs">{when(r.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {next && <div className="p-3 text-center"><AdminButton variant="outline" loading={busy} onClick={() => load(next)}>Load more</AdminButton></div>}
        </Card>
      )}

      <Drawer open={!!open} onClose={() => setOpen(null)} title="Dream">
        {open && (
          <div className="space-y-4 text-sm">
            <div className="flex flex-wrap gap-2">
              <Badge tone={STATUS[open.status]?.tone ?? "muted"}>{STATUS[open.status]?.label ?? open.status}</Badge>
              {open.reading && <Badge tone={PHAL[open.reading.phal]?.tone ?? "gold"}>{PHAL[open.reading.phal]?.label}</Badge>}
              <Badge tone="muted">{open.whenLabel}</Badge>
              {open.feeling && <Badge tone="muted">Felt {open.feeling}</Badge>}
              {open.recurring && <Badge tone="muted">{open.recurring === "first" ? "First time" : open.recurring === "often" ? "Comes often" : "Sometimes"}</Badge>}
            </div>
            <p className="whitespace-pre-wrap rounded-lg border p-3" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}>{open.text}</p>
            {open.reading ? (
              <div className="space-y-2">
                <p className="text-base font-semibold" style={{ color: "var(--a-fg)" }}>{open.reading.title}</p>
                <p>{open.reading.essence}</p>
                {open.reading.symbols.map((x) => <div key={x.key} className="rounded-lg border p-2" style={{ borderColor: "var(--a-border)" }}><p className="font-semibold">{x.name} <span className="text-xs" style={{ color: "var(--a-faint)" }}>({x.key})</span></p><p className="text-xs"><b>Shastra:</b> {x.shastra}</p><p className="text-xs"><b>Mind:</b> {x.mind}</p><p className="text-xs"><b>Here:</b> {x.here}</p></div>)}
                <p><b>Mind:</b> {open.reading.mind}</p>
                {open.reading.chart && <p><b>Chart:</b> {open.reading.chart}</p>}
                <p><b>Message:</b> {open.reading.message}</p>
                {open.reading.remedy && <p><b>Remedy ({open.reading.remedy.title}):</b> {open.reading.remedy.how}</p>}
              </div>
            ) : open.reply ? <p style={{ color: "var(--a-muted)" }}>{open.reply}</p> : null}
            {open.report && (
              <Card className="space-y-2 p-3">
                <p className="font-semibold text-rose-600">Reported: {REPORT[open.report.reason] ?? open.report.reason}</p>
                {open.report.note && <p>{open.report.note}</p>}
                <Field label="Your note"><AdminTextarea rows={2} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
                <div className="flex gap-2"><AdminButton variant="outline" onClick={() => review("ok")}>Reading is fine</AdminButton><AdminButton variant="outline" onClick={() => review("bad")}>Bad reading</AdminButton></div>
                {open.review && <p className="text-xs" style={{ color: "var(--a-muted)" }}>Checked: {open.review.status} by {open.review.by}</p>}
              </Card>
            )}
            <p className="text-xs" style={{ color: "var(--a-faint)" }}>Customer {open.customerId} · {when(open.createdAt)}{open.ms ? ` · ${(open.ms / 1000).toFixed(1)} s` : ""}</p>
            <AdminButton variant="outline" onClick={() => setConfirmDel(true)}><Trash2 size={14} /> Delete</AdminButton>
          </div>
        )}
      </Drawer>
      <ConfirmDialog open={confirmDel} onClose={() => setConfirmDel(false)} onConfirm={remove} title="Delete this dream?" message="It is removed from the customer's diary too." confirmLabel="Delete" danger />
    </div>
  );
}

/* ---------------- settings ---------------- */

function Num({ label, hint, value, onChange, step = 1 }: { label: string; hint?: string; value: number; onChange: (n: number) => void; step?: number }) {
  return <Field label={label} hint={hint}><AdminInput type="number" step={step} value={Number.isFinite(value) ? value : ""} onChange={(e) => onChange(e.target.value === "" ? NaN : Number(e.target.value))} /></Field>;
}
const Section = ({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) => (
  <Card className="space-y-4 p-5">
    <div><p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{title}</p>{hint && <p className="mt-0.5 text-xs" style={{ color: "var(--a-muted)" }}>{hint}</p>}</div>
    {children}
  </Card>
);

function SettingsForm() {
  const { toast } = useAdminToast();
  const [s, setS] = useState<DreamSettings | null>(null);
  const [aiOk, setAiOk] = useState(true);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void dreamAdminApi.settings().then((r) => {
      if (!live) return;
      if (!r.ok) return toast(r.message, "error");
      setS(r.data.settings); setAiOk(r.data.aiConfigured);
    });
    return () => { live = false; };
  }, [toast]);
  if (!s) return <StatsSkeleton count={3} />;
  const set = <K extends keyof DreamSettings>(k: K, v: DreamSettings[K]) => setS({ ...s, [k]: v });
  const save = async () => {
    setSaving(true);
    const { updatedAt: _u, ...rest } = s;
    void _u;
    const r = await dreamAdminApi.saveSettings(rest);
    setSaving(false);
    if (r.ok) { setS(r.data); toast("Dream meaning settings saved", "success"); } else toast(r.message, "error");
  };
  return (
    <div className="space-y-6">
      <div className="flex justify-end"><AdminButton onClick={save} disabled={saving}>{saving ? "Saving…" : "Save settings"}</AdminButton></div>
      {!aiOk && <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">GEMINI_API_KEY is not set on this server, so Dream Meaning is hidden in the app. Add the key in the server environment and redeploy.</Card>}
      <Section title="On / off">
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.enabled} onChange={(v) => set("enabled", v)} label="Show Dream Meaning in the app" />
          <Toggle checked={s.useChart} onChange={(v) => set("useChart", v)} label="Read the dream with the customer's chart (dasha, gochar) when saved" />
        </div>
      </Section>
      <Section title="Limits" hint="Refused, unclear or failed dreams never count.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Num label="Free readings per person per day" value={s.freePerDay} onChange={(n) => set("freePerDay", n)} />
          <Num label="Readings per day, everyone (cap)" hint="Cost guard. 0 = no cap" value={s.dailyGlobalCap} onChange={(n) => set("dailyGlobalCap", n)} />
          <Num label="Dreams per person in 10 minutes" hint="Burst guard" value={s.burstPer10Min} onChange={(n) => set("burstPer10Min", n)} />
          <Num label="Shortest dream (characters)" value={s.minChars} onChange={(n) => set("minChars", n)} />
          <Num label="Longest dream (characters)" value={s.maxChars} onChange={(n) => set("maxChars", n)} />
          <Num label="Keep dreams (days)" hint="The customer's diary. Reported ones stay until checked" value={s.storeDays} onChange={(n) => set("storeDays", n)} />
        </div>
      </Section>
      <Section title="AI">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Model" hint="Empty = the server default"><AdminInput value={s.model} maxLength={80} onChange={(e) => set("model", e.target.value)} placeholder="gemini-3.5-flash-lite" /></Field>
          <Field label="Backup model" hint="Used when the first is busy"><AdminInput value={s.fallbackModel} maxLength={80} onChange={(e) => set("fallbackModel", e.target.value)} /></Field>
          <Num label="AI cost per reading (₹, for the report)" value={s.costPerReadingPaise / 100} step={0.01} onChange={(n) => set("costPerReadingPaise", Math.round(n * 100))} />
        </div>
        <Field label="Tone notes for the AI" hint="The safety rules always apply."><AdminTextarea rows={3} maxLength={1500} value={s.extraInstructions} onChange={(e) => set("extraInstructions", e.target.value)} /></Field>
      </Section>
      <Section title="Texts in the app">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Note under every reading"><AdminTextarea rows={2} maxLength={300} value={s.disclaimer} onChange={(e) => set("disclaimer", e.target.value)} /></Field>
          <Field label="Astrologer button text"><AdminInput maxLength={100} value={s.ctaText} onChange={(e) => set("ctaText", e.target.value)} /></Field>
          <Field label="Reply when it is a question, not a dream"><AdminTextarea rows={2} maxLength={300} value={s.notDreamReply} onChange={(e) => set("notDreamReply", e.target.value)} /></Field>
          <Field label="Reply when the dream is not clear"><AdminTextarea rows={3} maxLength={400} value={s.unclearReply} onChange={(e) => set("unclearReply", e.target.value)} /></Field>
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>The crisis message, helpline and bad words come from Ask AstroUnkle settings.</p>
      </Section>
    </div>
  );
}
