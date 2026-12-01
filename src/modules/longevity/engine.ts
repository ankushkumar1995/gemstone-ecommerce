/**
 * Lifestyle longevity estimate. Pure functions, no I/O, nothing stored.
 *
 * Method (standard actuarial approach):
 *   1. Start from India's life table for the person's sex (SRS 2016-20) and
 *      turn each age band's chance of dying into a yearly hazard.
 *   2. Combine the person's factors into one relative risk: hazard ratios
 *      multiply (logs add). Weight, waist, BP and diabetes overlap (one causes
 *      another), so in that group the largest counts fully and the rest by half.
 *   3. Divide by the "average Indian" risk built from how common each answer is,
 *      because the life table already contains everyone's habits.
 *   4. Relative risks shrink with age (well known in cohort studies), so the
 *      effect is faded from 50 to 90.
 *   5. Re-run the life table with the changed hazards from the person's age:
 *      years still to live, plus a range for the uncertainty of any one person.
 * It is a population estimate for someone with these answers, never a
 * prediction for one person.
 */
import { lifeTable, LIFE_TABLE_SOURCE, type Sex } from "./life-table";
import { FACTORS, METHOD_VERSION, bmiBand, factor, sleepBand, waistBand, type FactorKey } from "./factors";

export interface LongevityInput {
  age: number;
  sex: Sex;
  heightCm: number;
  weightKg: number;
  smoking: string;
  smokeless: string;
  alcohol: string;
  activity: string;
  sleepHours: number;
  diet: string;
  bp: string;
  diabetes: string;
  /** Optional: unknown counts as average. */
  waistCm?: number | null;
  family?: string | null;
  stress?: string | null;
}

export interface FactorResult {
  key: FactorKey;
  label: string;
  answer: string;
  /** Years compared with an average Indian of the same age and sex (+ = helps). */
  years: number;
  status: "good" | "neutral" | "risk" | "unknown";
  tip: string | null;
}
export interface Lever { key: FactorKey; title: string; years: number; tip: string }

export interface LongevityResult {
  methodVersion: string;
  sources: { lifeTable: string; factors: { key: FactorKey; label: string; source: string }[] };
  age: number;
  sex: Sex;
  bmi: { value: number; band: string; label: string };
  /** Average Indian of this age and sex. */
  average: { yearsLeft: number; lifespan: number };
  estimate: { yearsLeft: number; lifespan: number; low: number; high: number };
  /** Age of an average person with the same years still ahead. */
  healthAge: number;
  /** 5-99, 70 = average. */
  score: number;
  band: "excellent" | "good" | "fair" | "needs_care";
  factors: FactorResult[];
  levers: Lever[];
  /** Tests worth doing (unknown or risky answers). */
  checks: string[];
  /** Most modifiable answers at their best: the realistic upper end. */
  bestCase: { lifespan: number };
}

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const r1 = (v: number) => Math.round(v * 10) / 10;

/** Effect fades with age: full until 50, 40% left at 90. */
const fade = (age: number) => (age <= 50 ? 1 : age >= 90 ? 0.4 : 1 - (0.6 * (age - 50)) / 40);

/** Yearly hazard of the life table at exact age `y`. */
function baseHazard(sex: Sex, y: number): number {
  const rows = lifeTable(sex);
  for (const row of rows) {
    if (row.n === null || row.q === null) return 1 / row.e;
    if (y < row.x + row.n) return -Math.log(1 - row.q) / row.n;
  }
  return 1 / rows[rows.length - 1].e;
}

const LAST_AGE = 110;
/**
 * Years still to live from `age`. `logRel(t)` = log relative risk t years from
 * now (it can change over time, e.g. after quitting smoking). One-year steps;
 * after 110 the open-ended hazard of the last age band is used.
 */
function yearsLeft(sex: Sex, age: number, logRel: number | ((t: number) => number)): number {
  const rel = typeof logRel === "number" ? () => logRel : logRel;
  let s = 1, total = 0;
  for (let y = age; y < LAST_AGE; y += 1) {
    const mu = baseHazard(sex, y + 0.5) * Math.exp(rel(y - age + 0.5) * fade(y + 0.5));
    total += (s * (1 - Math.exp(-mu))) / mu;
    s *= Math.exp(-mu);
    if (s < 1e-6) return total;
  }
  const muEnd = baseHazard(sex, LAST_AGE) * Math.exp(rel(LAST_AGE - age) * fade(LAST_AGE));
  return total + s / muEnd;
}

/** Smoking risk after quitting, by years since quitting (Jha et al., NEJM 2013). */
function quitHr(since: number): number {
  if (since < 5) return 1.72;
  if (since < 10) return 1.48;
  if (since < 20) return 1.24;
  return 1.06;
}
/** Years since quitting at the time of answering (middle of each choice). */
const SINCE: Record<string, number> = { former_0: 2.5, former_5: 7, former_10: 15, former_20: 25, quit_now: 0 };

type Answers = Record<FactorKey, string | null>;

function answersOf(i: LongevityInput): { a: Answers; bmi: number } {
  const bmi = i.weightKg / (i.heightCm / 100) ** 2;
  return {
    bmi,
    a: {
      smoking: i.smoking, smokeless: i.smokeless, alcohol: i.alcohol, activity: i.activity,
      sleep: sleepBand(i.sleepHours), diet: i.diet, bmi: bmiBand(bmi),
      waist: i.waistCm ? waistBand(i.waistCm, i.sex) : null,
      bp: i.bp === "unknown" ? null : i.bp,
      diabetes: i.diabetes === "unknown" ? null : i.diabetes,
      family: i.family && i.family !== "unknown" ? i.family : null,
      stress: i.stress ?? null,
    },
  };
}

const prevOf = (sex: Sex, p: { male: number; female: number }) => (sex === "male" ? p.male : sex === "female" ? p.female : (p.male + p.female) / 2);

/** Expected log-HR of one factor for the average Indian (also used for unknown answers). */
function meanLog(k: FactorKey, sex: Sex): number {
  const f = factor(k);
  const w = f.options.map((op) => prevOf(sex, op.prev));
  const sum = w.reduce((x, y) => x + y, 0) || 1;
  return f.options.reduce((acc, op, idx) => acc + (w[idx] / sum) * Math.log(op.hr), 0);
}

function logOf(k: FactorKey, answer: string | null, sex: Sex): number {
  if (answer === null) return meanLog(k, sex);
  if (k === "smoking" && answer in SINCE) return Math.log(quitHr(SINCE[answer]));
  const op = factor(k).options.find((x) => x.id === answer);
  return op ? Math.log(op.hr) : meanLog(k, sex);
}

/** Combine per-factor logs: habits add, the metabolic group overlaps. */
function combine(logs: Record<FactorKey, number>): number {
  let total = 0;
  const meta: number[] = [];
  for (const f of FACTORS) { if (f.group === "metabolic") meta.push(logs[f.key]); else total += logs[f.key]; }
  const pos = meta.filter((x) => x > 0).sort((x, y) => y - x);
  const neg = meta.filter((x) => x <= 0).reduce((x, y) => x + y, 0);
  total += (pos[0] ?? 0) + 0.5 * pos.slice(1).reduce((x, y) => x + y, 0) + neg;
  return total;
}

/**
 * Log relative risk against the average Indian, as a function of years from
 * now (only a former / just-quit smoker's risk moves over time). Kept within
 * 0.55x to 5x: beyond that the studies say little.
 */
function relLog(a: Answers, sex: Sex): (t: number) => number {
  const logs = {} as Record<FactorKey, number>;
  const avg = {} as Record<FactorKey, number>;
  for (const f of FACTORS) { logs[f.key] = logOf(f.key, a[f.key], sex); avg[f.key] = meanLog(f.key, sex); }
  const avgC = combine(avg);
  // Many risks together add up less than fully (they share causes), so above
  // about 2x the extra is softened instead of cut off: every change still counts.
  const soft = (x: number) => (x <= 0.7 ? x : 0.7 + (x - 0.7) * 0.55);
  const total = (l: Record<FactorKey, number>) => clamp(soft(combine(l) - avgC), Math.log(0.55), Math.log(8));
  const since = a.smoking !== null ? SINCE[a.smoking] : undefined;
  if (since === undefined) { const v = total(logs); return () => v; }
  return (t) => total({ ...logs, smoking: Math.log(quitHr(since + t)) });
}

const BAND_LABEL: Record<string, string> = Object.fromEntries(factor("bmi").options.map((op) => [op.id, op.label]));

export function estimateLongevity(input: LongevityInput): LongevityResult {
  const age = Math.floor(input.age);
  const sex = input.sex;
  const { a, bmi } = answersOf(input);
  const rel = relLog(a, sex);
  const avgLeft = yearsLeft(sex, age, 0);
  const left = yearsLeft(sex, age, rel);

  // Range: any one person differs from the average of people like them; unknown answers widen it.
  const unknown = (["bp", "diabetes"] as FactorKey[]).filter((k) => a[k] === null).length;
  const u = Math.log(1.3 + 0.08 * unknown);
  const low = yearsLeft(sex, age, (t) => rel(t) + u);
  const high = yearsLeft(sex, age, (t) => rel(t) - u);

  // Health age: the age at which an average person has the same years ahead.
  let lo = 18, hi = 100;
  for (let k = 0; k < 40; k++) { const m = (lo + hi) / 2; if (yearsLeft(sex, m, 0) > left) lo = m; else hi = m; }
  const healthAge = Math.round(clamp((lo + hi) / 2, 18, 100));

  const score = Math.round(clamp(70 - (40 * rel(0)) / Math.log(2), 5, 99));
  const band = score >= 85 ? "excellent" : score >= 68 ? "good" : score >= 50 ? "fair" : "needs_care";

  const factors: FactorResult[] = FACTORS.map((f) => {
    const ans = a[f.key];
    const alt = { ...a, [f.key]: null } as Answers; // this factor at the average
    const years = r1(left - yearsLeft(sex, age, relLog(alt, sex)));
    const op = ans === null ? null : f.options.find((x) => x.id === ans);
    const status: FactorResult["status"] = ans === null ? "unknown" : years >= 0.3 ? "good" : years <= -0.3 ? "risk" : "neutral";
    return { key: f.key, label: f.label, answer: op?.label ?? "Not answered", years, status, tip: ans !== f.best ? f.tip : null };
  });

  // What helps most: each changeable answer moved to its best, one at a time.
  const levers: Lever[] = FACTORS.filter((f) => f.modifiable && a[f.key] !== null && reachable(f.key, a[f.key]!) !== null)
    .map((f) => {
      const alt = { ...a, [f.key]: reachable(f.key, a[f.key]!) } as Answers;
      return { key: f.key, title: leverTitle(f.key, a[f.key]!), years: r1(yearsLeft(sex, age, relLog(alt, sex)) - left), tip: f.tip };
    })
    .filter((l) => l.years >= 0.3)
    .sort((x, y) => y.years - x.years)
    .slice(0, 4);

  const best = { ...a };
  for (const f of FACTORS) { const to = f.modifiable && best[f.key] !== null ? reachable(f.key, best[f.key]!) : null; if (to) best[f.key] = to; }
  const bestLeft = yearsLeft(sex, age, relLog(best, sex));

  const checks: string[] = [];
  if (a.bp === null) checks.push("Get your blood pressure checked. It takes two minutes at any pharmacy or clinic.");
  else if (a.bp === "high" || a.bp === "elevated") checks.push("Check your blood pressure every 3 months and see a doctor if it stays at 140/90 or more.");
  if (a.diabetes === null && age >= 25) checks.push("Get an HbA1c (sugar) test. One in ten Indian adults has diabetes and many do not know it.");
  else if (a.diabetes === "uncontrolled") checks.push("See your doctor about sugar control (HbA1c). Good control lowers the extra risk a lot.");
  if ((a.bmi === "25to27" || a.bmi === "27to30" || a.bmi === "30to35" || a.bmi === "ge35" || a.waist === "high" || a.waist === "very_high") && age >= 30) checks.push("Check cholesterol (lipid profile) once a year.");
  if (a.family === "yes") checks.push("With heart disease in the family, a yearly check of BP, sugar and cholesterol is worth it from your 30s.");
  if (a.smoking?.startsWith("current") || a.smokeless === "yes") checks.push("Ask a dentist or doctor to look inside your mouth once a year (early signs of tobacco damage).");

  return {
    methodVersion: METHOD_VERSION,
    sources: { lifeTable: LIFE_TABLE_SOURCE, factors: FACTORS.map((f) => ({ key: f.key, label: f.label, source: f.source })) },
    age, sex,
    bmi: { value: r1(bmi), band: a.bmi!, label: BAND_LABEL[a.bmi!] ?? "" },
    average: { yearsLeft: r1(avgLeft), lifespan: Math.round(age + avgLeft) },
    estimate: { yearsLeft: r1(left), lifespan: Math.round(age + left), low: Math.round(age + Math.min(low, left)), high: Math.round(age + Math.max(high, left)) },
    healthAge, score, band, factors, levers, checks,
    bestCase: { lifespan: Math.round(age + Math.max(bestLeft, left)) },
  };
}

/**
 * The realistic better answer from `from`, or null if there is none. A former
 * smoker cannot become "never"; diabetes cannot be undone, only controlled;
 * high BP becomes "controlled".
 */
function reachable(k: FactorKey, from: string): string | null {
  const f = factor(k);
  if (from === f.best) return null;
  // Quitting today: the risk falls year by year (see quitHr).
  if (k === "smoking") return from.startsWith("current") ? "quit_now" : null;
  if (k === "smokeless") return from === "yes" ? "former" : null;
  if (k === "diabetes") return from === "uncontrolled" ? "controlled" : null;
  if (k === "bp") return from === "high" ? "controlled" : from === "elevated" ? "normal" : null;
  return f.best;
}

function leverTitle(k: FactorKey, from: string): string {
  switch (k) {
    case "smoking": return from.startsWith("former") ? "Stay smoke-free" : "Quit smoking";
    case "smokeless": return "Stop gutka / khaini";
    case "alcohol": return "Drink less alcohol";
    case "activity": return "Walk or exercise 150 min a week";
    case "sleep": return "Sleep 7 to 8 hours";
    case "diet": return "Eat more home food, vegetables and fruit";
    case "bmi": return from === "lt18" || from === "18to20" ? "Reach a healthy weight" : "Bring your weight down to BMI 20-23";
    case "waist": return "Reduce belly fat";
    case "bp": return from === "high" ? "Get BP under control" : "Get BP to normal";
    case "diabetes": return "Keep sugar well controlled";
    case "stress": return "Lower stress";
    default: return "Improve this";
  }
}
