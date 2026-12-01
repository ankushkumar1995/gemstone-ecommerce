/**
 * Life expectancy (longevity) calculator: public API of the module.
 * Nothing the person enters is stored or logged: it is health data.
 */
import { z } from "zod";
import { ok, fail, type Result } from "@/core/result";
import { AppErrors } from "@/core/errors";
import { astroSettingsService } from "@/modules/astro-settings";
import { FACTORS, METHOD_VERSION, type FactorKey } from "./factors";
import { estimateLongevity, type LongevityResult } from "./engine";
import { LIFE_TABLE_SOURCE } from "./life-table";

export type { LongevityResult } from "./engine";

const ids = (k: FactorKey) => FACTORS.find((f) => f.key === k)!.options.map((o) => o.id) as [string, ...string[]];

const inputSchema = z.object({
  // Under the minimum age gets its own clear message below.
  age: z.number().int().min(1).max(100),
  sex: z.enum(["male", "female", "any"]),
  heightCm: z.number().min(120).max(220),
  weightKg: z.number().min(30).max(250),
  smoking: z.enum(ids("smoking")),
  smokeless: z.enum(ids("smokeless")),
  alcohol: z.enum(ids("alcohol")),
  activity: z.enum(ids("activity")),
  sleepHours: z.number().min(3).max(14),
  diet: z.enum(ids("diet")),
  bp: z.enum([...ids("bp"), "unknown"]),
  diabetes: z.enum([...ids("diabetes"), "unknown"]),
  waistCm: z.number().min(50).max(200).nullish(),
  family: z.enum([...ids("family"), "unknown"]).nullish(),
  stress: z.enum(ids("stress")).nullish(),
}).strict();

export interface LongevityConfig {
  enabled: boolean;
  minAge: number;
  showHealthAge: boolean;
  showAstroLink: boolean;
  methodVersion: string;
  lifeTableSource: string;
  /** Questions and answers, in the order to ask them (labels come from here so app and web stay the same). */
  factors: { key: FactorKey; label: string; modifiable: boolean; options: { id: string; label: string }[] }[];
}

export const longevityService = {
  async config(): Promise<LongevityConfig> {
    const s = (await astroSettingsService.get()).longevity;
    return {
      ...s,
      methodVersion: METHOD_VERSION,
      lifeTableSource: LIFE_TABLE_SOURCE,
      factors: FACTORS.map((f) => ({ key: f.key, label: f.label, modifiable: f.modifiable, options: f.options.map((o) => ({ id: o.id, label: o.label })) })),
    };
  },

  async estimate(body: unknown): Promise<Result<LongevityResult & { showHealthAge: boolean; showAstroLink: boolean }>> {
    const s = (await astroSettingsService.get()).longevity;
    if (!s.enabled) return fail(AppErrors.validation("This calculator is not available right now.", { reason: "OFF" }));
    const p = inputSchema.safeParse(body);
    if (!p.success) {
      const first = p.error.issues[0];
      return fail(AppErrors.validation(first ? `Please check ${String(first.path[0] ?? "your answers")}.` : "Please check your answers.", { reason: "INVALID", field: String(first?.path[0] ?? "") }));
    }
    if (p.data.age < s.minAge) return fail(AppErrors.validation(`This calculator is for people aged ${s.minAge} and above.`, { reason: "TOO_YOUNG" }));
    const bmi = p.data.weightKg / (p.data.heightCm / 100) ** 2;
    if (bmi < 12 || bmi > 70) return fail(AppErrors.validation("Please check your height and weight.", { reason: "INVALID", field: "weightKg" }));
    return ok({ ...estimateLongevity(p.data), showHealthAge: s.showHealthAge, showAstroLink: s.showAstroLink });
  },
};
