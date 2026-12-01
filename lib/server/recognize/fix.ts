import type { Basis } from "./choose";

export type Per100 = { kcal: number; protein: number; carb: number; fat: number };

// 只修正不判失败：克数 1–3000；热量 0–900；三大营养素各 0–100，之和超 100 按比例缩；model 来源热量与宏量对不上时按宏量重算
export function fixPer100(v: Partial<Per100>, basis: Basis): Per100 {
  const c = (x: unknown, max: number) => Math.min(Math.max(Number.isFinite(Number(x)) ? Number(x) : 0, 0), max);
  let protein = c(v.protein, 100), carb = c(v.carb, 100), fat = c(v.fat, 100);
  const sum = protein + carb + fat;
  if (sum > 100) { const k = 100 / sum; protein *= k; carb *= k; fat *= k; }
  let kcal = c(v.kcal, 900);
  const byMacro = protein * 4 + carb * 4 + fat * 9;
  if (basis === "model" && (kcal === 0 || Math.abs(byMacro - kcal) > kcal * 0.4)) kcal = Math.min(byMacro, 900);
  const r1 = (x: number) => Math.round(x * 10) / 10;
  return { kcal: r1(kcal), protein: r1(protein), carb: r1(carb), fat: r1(fat) };
}

export function fixGrams(g: unknown, portions: { grams: number }[]): number {
  const n = Math.round(Number(g));
  if (Number.isFinite(n) && n >= 1) return Math.min(n, 3000);
  return Math.round(portions[0]?.grams ?? 100);
}
