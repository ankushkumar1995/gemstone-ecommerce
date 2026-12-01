/**
 * Lifestyle and health factors with their effect on all-cause mortality
 * (hazard ratio, HR: 1 = no change, 2 = twice the yearly risk of dying).
 * Values are rounded, conservative readings of large studies and meta-analyses;
 * the source is kept next to each factor. `prev` is how common each answer is
 * among Indian adults (NFHS-5, GATS-2, ICMR-INDIAB), used only to find the
 * "average Indian" so the life table (which already includes everyone's habits)
 * is not counted twice.
 *
 * Changing a number here changes results: bump METHOD_VERSION.
 */
export const METHOD_VERSION = "2026.11-1";

export type FactorKey = "smoking" | "smokeless" | "alcohol" | "activity" | "sleep" | "diet" | "bmi" | "waist" | "bp" | "diabetes" | "family" | "stress";
export type Group = "habit" | "metabolic" | "other";

export interface Option { id: string; label: string; hr: number; prev: { male: number; female: number } }
export interface FactorDef {
  key: FactorKey;
  label: string;
  group: Group;
  /** Can the person change it? (family history cannot) */
  modifiable: boolean;
  /** Best realistic answer for the "what if" suggestions. */
  best: string;
  source: string;
  options: Option[];
  /** Short advice when the answer is not the best one. */
  tip: string;
}

const o = (id: string, label: string, hr: number, male: number, female = male): Option => ({ id, label, hr, prev: { male, female } });

export const FACTORS: FactorDef[] = [
  {
    key: "smoking", label: "Smoking (cigarette, bidi, hookah)", group: "habit", modifiable: true, best: "never",
    source: "Jha et al., NEJM 2013; Jha et al., NEJM 2008 (India); GATS-2 2016-17",
    tip: "Quitting at any age adds years; the earlier the better. Free help: National Tobacco Quitline 1800-11-2356.",
    options: [
      o("never", "Never", 1.0, 0.72, 0.97),
      o("former_20", "Quit 20+ years ago", 1.06, 0.03, 0.005),
      o("former_10", "Quit 10-19 years ago", 1.24, 0.02, 0.003),
      o("former_5", "Quit 5-9 years ago", 1.48, 0.02, 0.003),
      o("former_0", "Quit in the last 5 years", 1.72, 0.02, 0.004),
      o("current_light", "Smoke, under 10 a day", 1.8, 0.1, 0.012),
      o("current", "Smoke, 10-19 a day", 2.3, 0.06, 0.006),
      o("current_heavy", "Smoke, 20 or more a day", 2.8, 0.03, 0.002),
    ],
  },
  {
    key: "smokeless", label: "Gutka, khaini, paan masala with tobacco", group: "habit", modifiable: true, best: "no",
    source: "Gupta et al., Indian J Med Res 2018 (meta-analysis of smokeless tobacco in South Asia); GATS-2",
    tip: "Smokeless tobacco raises the risk of mouth cancer and heart disease. Stopping lowers it within a few years.",
    options: [o("no", "No", 1.0, 0.68, 0.86), o("former", "Used to, stopped", 1.1, 0.04, 0.02), o("yes", "Yes", 1.25, 0.28, 0.12)],
  },
  {
    key: "alcohol", label: "Alcohol", group: "habit", modifiable: true, best: "never",
    source: "GBD 2016 Alcohol Collaborators, Lancet 2018; Wood et al., Lancet 2018; NFHS-5",
    tip: "Less is better: no amount is fully safe. Stay under 1 drink a day and keep at least 2 days a week free.",
    options: [o("never", "Never", 1.0, 0.78, 0.99), o("occasional", "Sometimes (a few times a month)", 1.0, 0.08, 0.006), o("moderate", "1-2 drinks most days", 1.05, 0.08, 0.003), o("heavy", "3 or more drinks a day, or binges", 1.45, 0.06, 0.001)],
  },
  {
    key: "activity", label: "Exercise and brisk walking", group: "habit", modifiable: true, best: "meets",
    source: "Arem et al., JAMA Intern Med 2015; WHO physical activity guidelines 2020; ICMR-INDIAB",
    tip: "Aim for 150 minutes a week of brisk walking or yoga (about 30 minutes, 5 days). Even 10 minutes at a time counts.",
    options: [o("none", "Almost none", 1.45, 0.3, 0.38), o("low", "Under 150 min a week", 1.2, 0.27, 0.27), o("meets", "150-300 min a week", 1.0, 0.28, 0.25), o("high", "More than 300 min a week", 0.92, 0.15, 0.1)],
  },
  {
    key: "sleep", label: "Sleep", group: "habit", modifiable: true, best: "7to9",
    source: "Cappuccio et al., Sleep 2010 (meta-analysis, 1.3 million people)",
    tip: "Most adults do best with 7 to 8 hours. Fixed sleep and wake times help more than long weekend sleep.",
    options: [o("lt5", "Under 5 hours", 1.2, 0.04), o("5to6", "5-6 hours", 1.12, 0.1), o("6to7", "6-7 hours", 1.04, 0.2), o("7to9", "7-9 hours", 1.0, 0.6), o("9to10", "9-10 hours", 1.15, 0.05), o("ge10", "10 hours or more", 1.3, 0.01)],
  },
  {
    key: "diet", label: "Food habits", group: "habit", modifiable: true, best: "balanced",
    source: "GBD 2017 Diet Collaborators, Lancet 2019",
    tip: "More dal, vegetables, fruit, whole grains and nuts; less fried food, sugar, maida and salt.",
    options: [o("balanced", "Mostly home food, vegetables, fruit, whole grains", 1.0, 0.22), o("mixed", "Mixed", 1.1, 0.5), o("poor", "Often fried, sweets, packaged or outside food", 1.25, 0.28)],
  },
  {
    key: "bmi", label: "Body weight (BMI, Asian cut-offs)", group: "metabolic", modifiable: true, best: "20to23",
    source: "Global BMI Mortality Collaboration, Lancet 2016; WHO Expert Consultation (Asian BMI), Lancet 2004; NFHS-5",
    tip: "For Indians a BMI of about 20 to 23 is healthiest. Losing even 5% of body weight helps sugar and BP.",
    options: [o("lt18", "Underweight (BMI under 18.5)", 1.5, 0.16, 0.19), o("18to20", "BMI 18.5-20", 1.1, 0.14), o("20to23", "BMI 20-23", 1.0, 0.28, 0.25), o("23to25", "BMI 23-25", 1.05, 0.19, 0.17), o("25to27", "BMI 25-27.5", 1.12, 0.12), o("27to30", "BMI 27.5-30", 1.25, 0.07, 0.08), o("30to35", "BMI 30-35", 1.5, 0.035, 0.045), o("ge35", "BMI 35 or more", 2.0, 0.005, 0.015)],
  },
  {
    key: "waist", label: "Waist (belly fat)", group: "metabolic", modifiable: true, best: "ok",
    source: "Pischon et al., NEJM 2008; IDF consensus (South Asian waist cut-offs)",
    tip: "Belly fat matters even at normal weight. Walking after meals and less sugar bring the waist down.",
    options: [o("ok", "Below the limit", 1.0, 0.6, 0.45), o("high", "Above the limit (men 90 cm, women 80 cm)", 1.15, 0.3, 0.35), o("very_high", "Well above (men 102 cm, women 88 cm)", 1.3, 0.1, 0.2)],
  },
  {
    key: "bp", label: "Blood pressure", group: "metabolic", modifiable: true, best: "normal",
    source: "Lewington et al., Lancet 2002 (Prospective Studies Collaboration); Ettehad et al., Lancet 2016; NFHS-5",
    tip: "Check BP once a year (every 3 months if high). Less salt, walking and medicines if prescribed bring the risk down a lot.",
    options: [o("normal", "Normal (under 120/80)", 1.0, 0.5), o("elevated", "Slightly high (120-139)", 1.12, 0.27), o("controlled", "High, controlled with medicine", 1.15, 0.06), o("high", "High (140/90 or more), not controlled", 1.45, 0.17)],
  },
  {
    key: "diabetes", label: "Diabetes (sugar)", group: "metabolic", modifiable: true, best: "no",
    source: "Emerging Risk Factors Collaboration, NEJM 2011; ICMR-INDIAB, Lancet Diabetes Endocrinol 2023",
    tip: "Test HbA1c once a year after 30. With diabetes, keeping HbA1c near 7 and BP normal removes much of the extra risk.",
    options: [o("no", "No", 1.0, 0.89), o("controlled", "Yes, well controlled", 1.5, 0.04), o("uncontrolled", "Yes, not well controlled", 2.1, 0.07)],
  },
  {
    key: "family", label: "Heart attack or stroke in a parent before 60", group: "other", modifiable: false, best: "no",
    source: "Lloyd-Jones et al., JAMA 2004 (Framingham Offspring Study)",
    tip: "Family history means earlier and more regular check-ups: BP, sugar and cholesterol every year.",
    options: [o("no", "No", 1.0, 0.82), o("yes", "Yes", 1.15, 0.18)],
  },
  {
    key: "stress", label: "Stress, worry, low mood", group: "other", modifiable: true, best: "low",
    source: "Russ et al., BMJ 2012 (psychological distress and mortality, 68 000 adults)",
    tip: "Daily walks, pranayama or meditation, enough sleep and talking to someone you trust lower stress. Tele-MANAS 14416 is free and confidential.",
    options: [o("low", "Low", 1.0, 0.4), o("medium", "Sometimes", 1.05, 0.4), o("high", "Often or most days", 1.18, 0.2)],
  },
];

export const factor = (k: FactorKey) => FACTORS.find((f) => f.key === k)!;

/** Asian BMI band for a value. */
export function bmiBand(bmi: number): string {
  if (bmi < 18.5) return "lt18";
  if (bmi < 20) return "18to20";
  if (bmi < 23) return "20to23";
  if (bmi < 25) return "23to25";
  if (bmi < 27.5) return "25to27";
  if (bmi < 30) return "27to30";
  if (bmi < 35) return "30to35";
  return "ge35";
}

/** Waist band (South Asian limits; "any" sex uses the midpoint). */
export function waistBand(cm: number, sex: "male" | "female" | "any"): string {
  const [hi, vhi] = sex === "male" ? [90, 102] : sex === "female" ? [80, 88] : [85, 95];
  return cm >= vhi ? "very_high" : cm >= hi ? "high" : "ok";
}

export function sleepBand(h: number): string {
  if (h < 5) return "lt5";
  if (h < 6) return "5to6";
  if (h < 7) return "6to7";
  if (h < 9) return "7to9";
  if (h < 10) return "9to10";
  return "ge10";
}
