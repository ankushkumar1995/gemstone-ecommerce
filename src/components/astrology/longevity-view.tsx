"use client";

/**
 * Life Expectancy Calculator (website). Same questions and the same server
 * method as the app (GET/POST /api/v1/tools/longevity). Nothing is stored.
 */
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { motion, AnimatePresence } from "framer-motion";
import { Activity, ArrowRight, Check, HeartPulse, Info, Lock, Sparkles, Stethoscope } from "lucide-react";
import { Container } from "@/components/ui/container";
import { Breadcrumb } from "@/components/ui/breadcrumb";
import { SectionHeader } from "@/components/ui/section-header";
import { Button } from "@/components/ui/button";
import type { LongevityConfig, LongevityResult } from "@/modules/longevity";

const inputClass =
  "w-full rounded-xl border border-foreground/15 bg-void px-4 py-3 text-sm text-foreground outline-none transition-colors placeholder:text-muted/70 focus:border-gold-400/70 focus:ring-2 focus:ring-gold-400/20";

type Res = LongevityResult & { showHealthAge: boolean; showAstroLink: boolean };
type Form = Record<string, string>;

const SMOKING = [
  { id: "never", label: "Never" }, { id: "former_20", label: "Quit 20+ years ago" }, { id: "former_10", label: "Quit 10-19 years ago" },
  { id: "former_5", label: "Quit 5-9 years ago" }, { id: "former_0", label: "Quit in the last 5 years" },
  { id: "current_light", label: "Smoke, under 10 a day" }, { id: "current", label: "Smoke, 10-19 a day" }, { id: "current_heavy", label: "Smoke, 20+ a day" },
];
const BAND: Record<Res["band"], { label: string; cls: string }> = {
  excellent: { label: "Excellent", cls: "text-emerald-300" },
  good: { label: "Good", cls: "text-lime-300" },
  fair: { label: "Fair", cls: "text-amber-300" },
  needs_care: { label: "Needs care", cls: "text-rose-300" },
};

function Pick({ name, label, hint, options, value, onChange, cols = 2 }: { name: string; label: string; hint?: string; options: { id: string; label: string }[]; value?: string; onChange: (v: string) => void; cols?: 1 | 2 | 3 }) {
  return (
    <fieldset className="space-y-2">
      <legend className="text-sm font-medium text-foreground">{label}</legend>
      {hint && <p className="text-xs text-muted">{hint}</p>}
      <div className={`grid gap-2 ${cols === 3 ? "sm:grid-cols-3" : cols === 2 ? "sm:grid-cols-2" : ""}`}>
        {options.map((o) => {
          const on = value === o.id;
          return (
            <label key={o.id} className={`flex cursor-pointer items-center gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm transition ${on ? "border-gold-400 bg-gold-400/10 text-foreground" : "border-foreground/15 text-muted hover:border-foreground/30"}`}>
              <input type="radio" name={name} value={o.id} checked={on} onChange={() => onChange(o.id)} className="accent-[#E5AD35]" />
              {o.label}
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}

export function LongevityView() {
  const [cfg, setCfg] = useState<LongevityConfig | null>(null);
  const [cfgError, setCfgError] = useState(false);
  const [f, setF] = useState<Form>({ sleepHours: "7" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [r, setR] = useState<Res | null>(null);
  const set = (k: string, v: string) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    fetch("/api/v1/tools/longevity").then((x) => x.json()).then((j) => { if (j?.success) setCfg(j.data); else setCfgError(true); }).catch(() => setCfgError(true));
  }, []);
  const opts = (k: string) => cfg?.factors.find((x) => x.key === k)?.options ?? [];
  const ready = useMemo(() => ["age", "sex", "heightCm", "weightKg", "smoking", "smokeless", "alcohol", "activity", "sleepHours", "diet", "bp", "diabetes"].every((k) => (f[k] ?? "").toString().trim() !== ""), [f]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy) return;
    setBusy(true); setError("");
    const n = (k: string) => (f[k] ? Number(f[k]) : null);
    const body = {
      age: n("age"), sex: f.sex, heightCm: n("heightCm"), weightKg: n("weightKg"), smoking: f.smoking, smokeless: f.smokeless, alcohol: f.alcohol,
      activity: f.activity, sleepHours: n("sleepHours"), diet: f.diet, bp: f.bp, diabetes: f.diabetes,
      waistCm: n("waistCm"), family: f.family || null, stress: f.stress || null,
    };
    try {
      const res = await fetch("/api/v1/tools/longevity", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const j = await res.json();
      if (!j?.success) { setError(j?.error?.message ?? "Could not calculate. Please try again."); return; }
      setR(j.data);
      setTimeout(() => document.getElementById("lon-result")?.scrollIntoView({ behavior: "smooth" }), 80);
    } catch {
      setError("Could not calculate. Check your internet and try again.");
    } finally {
      setBusy(false);
    }
  }

  const gain = r ? r.bestCase.lifespan - r.estimate.lifespan : 0;
  return (
    <div className="pb-6">
      <Container className="pt-6"><Breadcrumb items={[{ label: "Life Expectancy Calculator" }]} /></Container>

      <section className="relative overflow-hidden py-12 sm:py-14">
        <div aria-hidden className="pointer-events-none absolute left-1/2 top-0 h-[26rem] w-[26rem] -translate-x-1/2 rounded-full opacity-50 blur-3xl" style={{ background: "radial-gradient(circle, rgba(84,27,145,0.22), transparent 70%)" }} />
        <Container className="relative text-center">
          <span className="mx-auto mb-4 inline-flex items-center gap-2 rounded-full border border-gold-400/30 bg-gold-400/10 px-4 py-1.5 text-xs font-semibold uppercase tracking-[0.2em] text-gold-500"><HeartPulse size={14} /> Lifestyle & health · 1 minute</span>
          <h1 className="mx-auto max-w-3xl font-display text-4xl font-bold leading-tight text-foreground sm:text-5xl md:text-6xl">Life Expectancy <span className="text-gradient-gold">Calculator</span></h1>
          <p className="mx-auto mt-4 max-w-2xl text-base leading-relaxed text-muted">How long could you live, and what would add the most years? Based on India&apos;s official life table (SRS 2016-20) and large medical studies. Your answers are not saved.</p>
        </Container>
      </section>

      <Container>
        {cfgError ? <p className="text-center text-sm text-rose-500">Could not load the calculator. Please refresh the page.</p> : !cfg ? <p className="text-center text-sm text-muted">Loading…</p> : !cfg.enabled ? <p className="text-center text-sm text-muted">This calculator is not available right now.</p> : (
          <form onSubmit={submit} className="mx-auto max-w-3xl space-y-7 rounded-[2rem] border border-gold-400/25 bg-gradient-to-br from-gold-400/[0.06] to-nebula p-6 sm:p-8">
            <div className="grid gap-4 sm:grid-cols-3">
              <label className="block"><span className="mb-1.5 block text-sm font-medium text-foreground">Age</span><input inputMode="numeric" className={inputClass} placeholder="e.g. 34" value={f.age ?? ""} onChange={(e) => set("age", e.target.value.replace(/\D/g, "").slice(0, 3))} /></label>
              <label className="block"><span className="mb-1.5 block text-sm font-medium text-foreground">Height (cm)</span><input inputMode="decimal" className={inputClass} placeholder="e.g. 168" value={f.heightCm ?? ""} onChange={(e) => set("heightCm", e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} /></label>
              <label className="block"><span className="mb-1.5 block text-sm font-medium text-foreground">Weight (kg)</span><input inputMode="decimal" className={inputClass} placeholder="e.g. 68" value={f.weightKg ?? ""} onChange={(e) => set("weightKg", e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} /></label>
            </div>
            <Pick name="sex" label="Gender" cols={3} value={f.sex} onChange={(v) => set("sex", v)} options={[{ id: "male", label: "Male" }, { id: "female", label: "Female" }, { id: "any", label: "Prefer not to say" }]} />
            <Pick name="smoking" label="Smoking (cigarette, bidi, hookah)" value={f.smoking} onChange={(v) => set("smoking", v)} options={SMOKING} />
            <Pick name="smokeless" label="Gutka, khaini or paan with tobacco" cols={3} value={f.smokeless} onChange={(v) => set("smokeless", v)} options={opts("smokeless")} />
            <Pick name="alcohol" label="Alcohol" value={f.alcohol} onChange={(v) => set("alcohol", v)} options={opts("alcohol")} />
            <Pick name="activity" label="Exercise or brisk walking" value={f.activity} onChange={(v) => set("activity", v)} options={opts("activity")} />
            <label className="block max-w-xs"><span className="mb-1.5 block text-sm font-medium text-foreground">Sleep on most nights (hours)</span><input type="number" min={3} max={14} step={0.5} className={inputClass} value={f.sleepHours ?? ""} onChange={(e) => set("sleepHours", e.target.value)} /></label>
            <Pick name="diet" label="Food habits" cols={1} value={f.diet} onChange={(v) => set("diet", v)} options={opts("diet")} />
            <Pick name="bp" label="Blood pressure" value={f.bp} onChange={(v) => set("bp", v)} options={[...opts("bp"), { id: "unknown", label: "I don't know" }]} />
            <Pick name="diabetes" label="Diabetes (sugar)" value={f.diabetes} onChange={(v) => set("diabetes", v)} options={[...opts("diabetes"), { id: "unknown", label: "I don't know" }]} />
            <details className="rounded-xl border border-foreground/10 p-4">
              <summary className="cursor-pointer text-sm font-semibold text-gold-600">More accurate: 3 optional questions</summary>
              <div className="mt-4 space-y-6">
                <Pick name="family" label="Heart attack or stroke in a parent before 60?" cols={3} value={f.family} onChange={(v) => set("family", v)} options={[...opts("family"), { id: "unknown", label: "Don't know" }]} />
                <Pick name="stress" label="Stress, worry or low mood" cols={3} value={f.stress} onChange={(v) => set("stress", v)} options={opts("stress")} />
                <label className="block max-w-xs"><span className="mb-1.5 block text-sm font-medium text-foreground">Waist at the belly button (cm)</span><input inputMode="decimal" className={inputClass} placeholder="e.g. 86" value={f.waistCm ?? ""} onChange={(e) => set("waistCm", e.target.value.replace(/[^\d.]/g, "").slice(0, 5))} /></label>
              </div>
            </details>
            {error && <p className="text-sm text-rose-500" role="alert">{error}</p>}
            <div className="flex flex-wrap items-center gap-4">
              <Button type="submit" variant="gold" size="lg" disabled={!ready || busy}><HeartPulse size={16} /> {busy ? "Calculating…" : "See my result"}</Button>
              <span className="flex items-center gap-1.5 text-xs text-muted"><Lock size={12} /> Not saved · for adults {cfg.minAge}+</span>
            </div>
          </form>
        )}
      </Container>

      <AnimatePresence>
        {r && (
          <motion.section id="lon-result" initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} className="scroll-mt-24 py-14">
            <Container className="mx-auto max-w-3xl space-y-6">
              <div className="rounded-[2rem] bg-gradient-to-br from-royal-700 to-royal-500 p-7 text-white">
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-gold-200">Estimated lifespan</p>
                <p className="mt-1 font-display text-5xl font-bold">{r.estimate.low}–{r.estimate.high} <span className="text-2xl font-semibold">years</span></p>
                <p className="mt-1 text-sm text-white/80">Average for Indian {r.sex === "male" ? "men" : r.sex === "female" ? "women" : "people"} aged {r.age}: {r.average.lifespan} years</p>
                <div className="mt-5 grid gap-3 sm:grid-cols-2">
                  <div className="rounded-2xl bg-white/10 p-4"><p className="text-xs text-gold-200">HEALTH SCORE</p><p className="font-display text-3xl font-bold">{r.score}<span className="text-base">/100</span></p><p className={`text-sm font-semibold ${BAND[r.band].cls}`}>{BAND[r.band].label}</p></div>
                  {r.showHealthAge && <div className="rounded-2xl bg-white/10 p-4"><p className="text-xs text-gold-200">HEALTH AGE</p><p className="font-display text-3xl font-bold">{r.healthAge}</p><p className="text-sm text-white/80">{r.healthAge < r.age ? `${r.age - r.healthAge} years younger than you` : r.healthAge > r.age ? `${r.healthAge - r.age} years older than you` : "Same as your age"}</p></div>}
                </div>
              </div>

              {gain >= 1 && <div className="rounded-2xl border border-gold-400/40 bg-gold-400/10 p-5"><p className="font-semibold text-foreground">You could add about {gain} years</p><p className="text-sm text-muted">With the changes below, people like you live to about {r.bestCase.lifespan}.</p></div>}

              {r.levers.length > 0 && (
                <div className="space-y-3">
                  <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-foreground"><Sparkles size={18} /> What helps you most</h2>
                  {r.levers.map((l, i) => (
                    <div key={l.key} className="rounded-2xl border border-foreground/10 p-4">
                      <div className="flex items-center gap-3"><span className="flex h-7 w-7 items-center justify-center rounded-full bg-gold-400/15 text-sm font-bold text-gold-600">{i + 1}</span><p className="flex-1 font-semibold text-foreground">{l.title}</p><span className="rounded-full bg-emerald-500/15 px-3 py-0.5 text-sm font-semibold text-emerald-600">+{l.years.toFixed(1)} yr</span></div>
                      <p className="mt-2 text-sm text-muted">{l.tip}</p>
                    </div>
                  ))}
                </div>
              )}

              <div className="space-y-3">
                <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-foreground"><Activity size={18} /> How each answer counts</h2>
                <p className="text-xs text-muted">Compared with an average Indian of your age</p>
                <div className="divide-y divide-foreground/10 rounded-2xl border border-foreground/10">
                  {[...r.factors].sort((a, b) => a.years - b.years).map((x) => (
                    <div key={x.key} className="flex items-center gap-3 px-4 py-3">
                      <div className="flex-1"><p className="text-sm font-medium text-foreground">{x.label}</p><p className="text-xs text-muted">{x.answer}</p></div>
                      <span className={`text-sm font-semibold ${x.status === "good" ? "text-emerald-600" : x.status === "risk" ? "text-rose-500" : "text-muted"}`}>{x.status === "unknown" ? "Unknown" : x.status === "neutral" ? "Average" : `${x.years > 0 ? "+" : ""}${x.years.toFixed(1)} yr`}</span>
                    </div>
                  ))}
                </div>
              </div>

              {r.checks.length > 0 && (
                <div className="space-y-3">
                  <h2 className="flex items-center gap-2 font-display text-xl font-semibold text-foreground"><Stethoscope size={18} /> Tests worth doing</h2>
                  <ul className="space-y-2 rounded-2xl border border-foreground/10 p-4">{r.checks.map((c) => <li key={c} className="flex gap-2 text-sm text-muted"><Check size={16} className="mt-0.5 shrink-0 text-emerald-600" />{c}</li>)}</ul>
                </div>
              )}

              {r.score < 50 && <div className="rounded-2xl border border-rose-400/50 p-5"><p className="font-semibold text-foreground">Please see a doctor for a full check-up</p><p className="text-sm text-muted">Several answers raise risks a doctor can help lower, often quickly. If you feel low or stressed, Tele-MANAS 14416 is free and confidential.</p></div>}

              {r.showAstroLink && (
                <div className="rounded-[2rem] bg-gradient-to-br from-royal-500 to-royal-700 p-7 text-center text-white">
                  <h3 className="font-display text-xl font-semibold">Health in your kundli</h3>
                  <p className="mx-auto mt-2 max-w-md text-sm text-white/80">The 6th and 8th houses and your dasha periods: guidance and remedies from an expert astrologer.</p>
                  <Link href="/services" className="mt-5 inline-block"><Button variant="gold" size="lg">Talk to an astrologer <ArrowRight size={16} /></Button></Link>
                </div>
              )}

              <details className="rounded-2xl border border-foreground/10 p-4 text-sm text-muted">
                <summary className="cursor-pointer font-semibold text-gold-600">How this is calculated</summary>
                <p className="mt-3">We start from India&apos;s official life table for your age and gender ({r.sources.lifeTable}). Each answer changes the yearly risk by the amount found in large studies; overlapping risks (weight, BP, sugar) are not counted twice. The range shows how much people with the same answers differ.</p>
                <ul className="mt-2 space-y-1 text-xs">{r.sources.factors.map((s) => <li key={s.key}>• {s.label}: {s.source}</li>)}</ul>
                <p className="mt-2 text-xs">Method {r.methodVersion}</p>
              </details>
              <p className="flex items-start gap-2 text-xs text-muted"><Info size={14} className="mt-0.5 shrink-0" /> This is an estimate for people with answers like yours, not a prediction for you and not medical advice. Please consult a doctor about your health.</p>
            </Container>
          </motion.section>
        )}
      </AnimatePresence>

      <section className="bg-void py-16">
        <Container>
          <SectionHeader eyebrow="How it works" title={<>About the <span className="text-gradient-gold">Life Expectancy Calculator</span></>} className="mb-8" />
          <div className="mx-auto max-w-3xl space-y-4 text-sm leading-relaxed text-muted">
            <p>Life expectancy is how many more years, on average, people of your age and gender live in India. This calculator starts from the Registrar General of India&apos;s SRS life table and adjusts it for your habits and health using results from large studies: smoking and tobacco, alcohol, exercise, sleep, food, weight (with Asian BMI cut-offs), waist, blood pressure, diabetes, family history and stress.</p>
            <p>The most useful part is not the number but the list of changes that add the most years. Recheck every few months and watch your health score improve.</p>
          </div>
        </Container>
      </section>
    </div>
  );
}
