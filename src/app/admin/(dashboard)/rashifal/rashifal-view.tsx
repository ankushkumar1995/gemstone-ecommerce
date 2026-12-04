"use client";

/**
 * Admin: Daily Rashifal ("Aaj ka din"). Two tabs:
 *   Today     the morning job, AI writings against the cap, pushes sent and
 *             opened, people who read it, the last 7 days, and a preview of
 *             what one customer sees (with the facts the AI read).
 *   Settings  on / off, AI or written texts, models, daily AI cap, morning
 *             push and its times, words per language, AI tone.
 */
import { useCallback, useEffect, useState } from "react";
import { RefreshCw, RotateCcw } from "lucide-react";
import { AdminButton, AdminInput, AdminSelect, AdminTextarea, Badge, Card, Field, PageHeader, StatsSkeleton, Tabs, Toggle, useAdminToast } from "@/app/admin/_components";
import { rashifalAdminApi, type RashifalAdminStats, type RashifalSettings, type RashifalView } from "@/lib/admin-astro-api";

type Tab = "today" | "settings";
type Lang = "en" | "hi" | "hinglish";
const LANGS: { v: Lang; label: string }[] = [{ v: "en", label: "English" }, { v: "hi", label: "Hindi" }, { v: "hinglish", label: "Hinglish" }];
const time = (iso: string | null) => (iso ? new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kolkata" }) : "-");
const rs = (paise: number) => `₹${(paise / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");

export function RashifalAdminView() {
  const [tab, setTab] = useState<Tab>("today");
  return (
    <div className="space-y-6">
      <PageHeader title="Daily Rashifal" subtitle="Each customer's day from their Moon sign, dasha and today's gochar, with the morning &quot;Aaj ka din&quot; push." />
      <Tabs<Tab> value={tab} onChange={setTab} tabs={[{ value: "today", label: "Today" }, { value: "settings", label: "Settings" }]} />
      {tab === "today" ? <Today /> : <SettingsForm />}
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

/* ---------------- today ---------------- */

function Today() {
  const { toast } = useAdminToast();
  const [s, setS] = useState<RashifalAdminStats | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true);
    const r = await rashifalAdminApi.stats();
    setBusy(false);
    if (r.ok) setS(r.data); else toast(r.message, "error");
  }, [toast]);
  useEffect(() => { const x = setTimeout(() => { void load(); }, 0); return () => clearTimeout(x); }, [load]);
  if (!s) return <StatsSkeleton count={4} />;
  const run = s.run;
  return (
    <div className="space-y-6">
      {!s.aiConfigured && s.mode === "ai" && <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">GEMINI_API_KEY is not set on this server, so everyone gets the written texts. Add the key in the server environment and redeploy.</Card>}
      {!s.enabled && <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">Daily rashifal is turned off. Customers do not see it and no morning push goes out.</Card>}
      <div className="flex items-center justify-between gap-3">
        <p className="text-sm" style={{ color: "var(--a-muted)" }}>Today ({s.date}, IST). The morning job starts at 03:00 IST and runs with the 5-minute sweep.</p>
        <AdminButton variant="outline" onClick={() => load()} loading={busy}><RefreshCw size={15} /> Refresh</AdminButton>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Stat k="Morning job" v={run ? (run.done ? "Finished" : "Running") : "Not started"} sub={run ? `Started ${time(run.startedAt)}${run.finishedAt ? `, finished ${time(run.finishedAt)}` : ""}` : s.pushEnabled ? "Starts at 03:00 IST" : "Morning push is off"} />
        <Stat k="Pushes queued today" v={String(run?.queued ?? 0)} sub={run ? `${run.skipped} without birth details or alert off, ${run.late} too late` : undefined} />
        <Stat k="Pushes sent / opened" v={`${s.push.sent} / ${s.push.opened}`} sub={`${pct(s.push.opened, s.push.sent)} opened, ${s.push.queued} waiting, ${s.push.skipped + s.push.failed} not sent`} />
        <Stat k="People who read it today" v={String(s.viewersToday)} />
        <Stat k="AI writings today" v={`${s.ai.calls}${s.ai.cap ? ` / ${s.ai.cap}` : ""}`} sub={s.ai.cap ? "Daily cap, then written texts" : "No daily cap"} />
        <Stat k="AI texts ready" v={String(s.ai.written)} sub={s.ai.written ? `Average ${(s.ai.avgMs / 1000).toFixed(1)} s to write` : undefined} />
        <Stat k="Waiting or failed" v={String(s.ai.failedOrWaiting)} sub="These use written texts until the AI tries again" />
        <Stat k="AI cost today (estimate)" v={rs(s.ai.estCostPaise)} />
      </div>
      <Card className="overflow-x-auto p-0">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase tracking-wide" style={{ borderColor: "var(--a-border)", color: "var(--a-muted)" }}>
              <th className="px-4 py-3">Day</th><th className="px-4 py-3">People who read it</th><th className="px-4 py-3">Opens</th><th className="px-4 py-3">Pushes sent</th><th className="px-4 py-3">Pushes opened</th>
            </tr>
          </thead>
          <tbody>
            {s.days.slice().reverse().map((d) => (
              <tr key={d.date} className="border-b" style={{ borderColor: "var(--a-border)" }}>
                <td className="px-4 py-2">{d.date}</td><td className="px-4 py-2">{d.viewers}</td><td className="px-4 py-2">{d.views}</td><td className="px-4 py-2">{d.pushSent}</td><td className="px-4 py-2">{d.pushOpened} {d.pushSent ? <span style={{ color: "var(--a-faint)" }}>({pct(d.pushOpened, d.pushSent)})</span> : null}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </Card>
      <Preview />
    </div>
  );
}

function Preview() {
  const { toast } = useAdminToast();
  const [who, setWho] = useState("");
  const [lang, setLang] = useState<Lang | "">("");
  const [busy, setBusy] = useState(false);
  const [v, setV] = useState<(RashifalView & { facts: string }) | null>(null);
  const go = async () => {
    const q = who.trim();
    if (!q) return toast("Enter a phone number or customer id", "error");
    setBusy(true);
    const r = await rashifalAdminApi.preview({ ...(/^[a-f0-9]{24}$/i.test(q) ? { customerId: q } : { phone: q }), ...(lang ? { lang } : {}) });
    setBusy(false);
    if (r.ok) setV(r.data); else { setV(null); toast(r.message, "error"); }
  };
  return (
    <Card className="space-y-4 p-5">
      <div>
        <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>Preview for a customer</p>
        <p className="mt-0.5 text-xs" style={{ color: "var(--a-muted)" }}>Shows exactly what this customer sees today. It may write the AI text for their chart now (counts against the cap).</p>
      </div>
      <div className="grid items-end gap-3 sm:grid-cols-[2fr_1fr_auto]">
        <Field label="Phone number or customer id"><AdminInput value={who} onChange={(e) => setWho(e.target.value)} placeholder="98xxxxxxxx" /></Field>
        <Field label="Language"><AdminSelect value={lang} onChange={(e) => setLang(e.target.value as Lang | "")}>
          <option value="">Their language</option>{LANGS.map((l) => <option key={l.v} value={l.v}>{l.label}</option>)}
        </AdminSelect></Field>
        <AdminButton onClick={go} loading={busy}>Show</AdminButton>
      </div>
      {v && (
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone="royal">{v.score}/10</Badge>
              <Badge tone={v.source === "ai" ? "green" : "muted"}>{v.source === "ai" ? "AI text" : "Written text"}</Badge>
              <Badge tone="blue">Moon: {v.natal.signName}{v.natal.nakshatra ? `, ${v.natal.nakshatra}` : ""}</Badge>
              {v.dasha && <Badge tone="gold">{v.dasha.md} / {v.dasha.ad}</Badge>}
              {v.today.chandrashtama && <Badge tone="rose">Chandrashtama</Badge>}
              <Badge tone="muted">Push {v.alert.on ? `at ${v.alert.time}` : "off"}</Badge>
            </div>
            <p className="text-base font-semibold" style={{ color: "var(--a-fg)" }}>{v.headline}</p>
            <p className="text-sm" style={{ color: "var(--a-fg)" }}>{v.summary}</p>
            {v.areas.map((a) => <p key={a.key} className="text-sm"><b>{a.label} ({a.score}/5):</b> {a.text}</p>)}
            <p className="text-sm"><b>Do:</b> {v.do}. <b>Avoid:</b> {v.avoid}.</p>
            <p className="text-sm"><b>Remedy:</b> {v.remedy}</p>
            <p className="text-xs" style={{ color: "var(--a-muted)" }}>Lucky: {v.lucky.colour}, {v.lucky.number}. Week: {v.week.map((w) => w.score).join(" · ")}</p>
          </div>
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Facts the AI read (no name, date or place)</p>
            <pre className="whitespace-pre-wrap rounded-lg border p-3 text-xs" style={{ borderColor: "var(--a-border)", color: "var(--a-fg)" }}>{v.facts}</pre>
            <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--a-muted)" }}>Why this score</p>
            {v.factors.map((f) => <p key={f.key} className="text-xs"><b>{f.title}:</b> {f.value}. {f.note} <span style={{ color: f.effect === "good" ? "#059669" : f.effect === "caution" ? "#e11d48" : "var(--a-muted)" }}>({f.effect})</span></p>)}
          </div>
        </div>
      )}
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

function SettingsForm() {
  const { toast } = useAdminToast();
  const [s, setS] = useState<RashifalSettings | null>(null);
  const [defaults, setDefaults] = useState<RashifalSettings | null>(null);
  const [aiOk, setAiOk] = useState(true);
  const [times, setTimes] = useState("");
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let live = true;
    void rashifalAdminApi.settings().then((r) => {
      if (!live) return;
      if (!r.ok) return toast(r.message, "error");
      setS(r.data.settings); setDefaults(r.data.defaults); setAiOk(r.data.aiConfigured); setTimes(r.data.settings.times.join(", "));
    });
    return () => { live = false; };
  }, [toast]);
  if (!s || !defaults) return <StatsSkeleton count={3} />;
  const set = <K extends keyof RashifalSettings>(k: K, v: RashifalSettings[K]) => setS({ ...s, [k]: v });
  const setText = (l: Lang, k: "pushTitle" | "disclaimer", v: string) => setS({ ...s, texts: { ...s.texts, [l]: { ...s.texts[l], [k]: v } } });

  const save = async () => {
    setSaving(true);
    const { updatedAt: _u, ...rest } = s;
    void _u;
    const list = times.split(/[\s,]+/).map((t) => t.trim()).filter(Boolean);
    const r = await rashifalAdminApi.saveSettings({ ...rest, times: list });
    setSaving(false);
    if (r.ok) { setS(r.data); setTimes(r.data.times.join(", ")); toast("Daily rashifal settings saved", "success"); } else toast(r.message, "error");
  };

  return (
    <div className="space-y-6">
      <div className="flex justify-end"><AdminButton onClick={save} disabled={saving}>{saving ? "Saving…" : "Save settings"}</AdminButton></div>
      {!aiOk && <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">GEMINI_API_KEY is not set on this server, so the written texts are used even when the AI is chosen.</Card>}

      <Section title="On / off">
        <div className="flex flex-wrap gap-6">
          <Toggle checked={s.enabled} onChange={(v) => set("enabled", v)} label="Show the daily rashifal in the app" />
          <Toggle checked={s.pushEnabled} onChange={(v) => set("pushEnabled", v)} label="Send the morning push" />
        </div>
        <p className="text-xs" style={{ color: "var(--a-muted)" }}>The push also needs push notifications on, and the &quot;Daily rashifal&quot; group on, in Program settings → Push notifications. Customers can turn it off or change the time in the app.</p>
      </Section>

      <Section title="Words" hint="The numbers (day score, areas, factors) are always calculated from the chart. Only the words come from the AI. The AI text is shared by everyone with the same Moon sign, nakshatra and dasha on a day, so the cost grows with the number of different charts.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Who writes the words"><AdminSelect value={s.mode} onChange={(e) => set("mode", e.target.value as RashifalSettings["mode"])}>
            <option value="ai">AI (written texts when it fails)</option><option value="rules">Written texts only (no AI cost)</option>
          </AdminSelect></Field>
          <Field label="AI model" hint="Empty = the server default"><AdminInput value={s.model} maxLength={80} onChange={(e) => set("model", e.target.value)} placeholder="gemini-3.5-flash-lite" /></Field>
          <Field label="Fallback model" hint="Second try when the first is busy"><AdminInput value={s.fallbackModel} maxLength={80} onChange={(e) => set("fallbackModel", e.target.value)} /></Field>
          <Num label="AI writings per day, everyone (cap)" hint="Then written texts. 0 = no cap" value={s.dailyAiCap} onChange={(n) => set("dailyAiCap", n)} />
          <Num label="AI cost per writing (₹, for the report)" value={s.costPerAiPaise / 100} step={0.01} onChange={(n) => set("costPerAiPaise", Math.round(n * 100))} />
        </div>
        <Field label="Tone notes for the AI" hint="For example: mention family more, keep it short. The safety rules always apply."><AdminTextarea rows={3} maxLength={1500} value={s.extraInstructions} onChange={(e) => set("extraInstructions", e.target.value)} /></Field>
      </Section>

      <Section title="Morning push" hint="Times are IST. Customers pick one of these in the app; the default is used until they do.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Default time"><AdminSelect value={s.defaultTime} onChange={(e) => set("defaultTime", e.target.value)}>
            {[...new Set([...times.split(/[\s,]+/).filter((t) => /^\d{2}:\d{2}$/.test(t)), s.defaultTime])].sort().map((t) => <option key={t} value={t}>{t}</option>)}
          </AdminSelect></Field>
          <Field label="Times customers can pick" hint="HH:mm, comma separated. Keep them after 03:30"><AdminInput value={times} onChange={(e) => setTimes(e.target.value)} /></Field>
        </div>
      </Section>

      <Section title="Words per language" hint="{score} and {sign} are filled in."
        action={<AdminButton variant="outline" onClick={() => set("texts", defaults.texts)}><RotateCcw size={14} /> Default</AdminButton>}>
        <div className="grid gap-4 lg:grid-cols-3">
          {LANGS.map((l) => (
            <div key={l.v} className="space-y-3 rounded-lg border p-3" style={{ borderColor: "var(--a-border)" }}>
              <p className="text-sm font-semibold" style={{ color: "var(--a-fg)" }}>{l.label}</p>
              <Field label="Push title"><AdminInput value={s.texts[l.v].pushTitle} maxLength={80} onChange={(e) => setText(l.v, "pushTitle", e.target.value)} /></Field>
              <Field label="Note under the rashifal"><AdminTextarea rows={3} maxLength={300} value={s.texts[l.v].disclaimer} onChange={(e) => setText(l.v, "disclaimer", e.target.value)} /></Field>
            </div>
          ))}
        </div>
      </Section>
    </div>
  );
}
