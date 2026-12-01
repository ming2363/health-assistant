import type { Per100 } from "./fix";

// parts 的克数是配料可食部分；返回成菜每 100 克的营养（按配料总克数折算）
export function composePer100(parts: Array<{ grams: number; per100: Per100 }>): Per100 | null {
  const total = parts.reduce((s, p) => s + p.grams, 0);
  if (total <= 0) return null;
  const sum = (k: keyof Per100) => Math.round(parts.reduce((s, p) => s + p.per100[k] * p.grams / 100, 0) / total * 100 * 10) / 10;
  return { kcal: sum("kcal"), protein: sum("protein"), carb: sum("carb"), fat: sum("fat") };
}
