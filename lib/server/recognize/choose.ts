import { fixPer100 } from "./fix";
import { composePer100 } from "./compose";
import type { FoodHit } from "../foods/search";
import type { Dish } from "../repo/dishes";

export type Basis = "dish" | "food" | "compose" | "web" | "model" | "manual";
export type DraftItem = {
  name: string; nameEn?: string | null; kind?: "food" | "dish"; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number;
  source: "ai" | "dish" | "food" | "manual"; dishId: number | null; foodId: string | null;
  basis: Basis; basisLabel: string; gramsBasis: string | null;
  portions: Array<{ label: string; grams: number }>; ingredients: Array<{ name: string; nameEn?: string; grams: number }>; confidence: number;
};
export type Candidates = { foods: FoodHit[]; ingredientFoods: FoodHit[]; dishes: Dish[] };
export type Resolved = DraftItem & { pendingSearch: boolean };

const LABEL: Record<Basis, string> = { dish: "我的菜品", food: "", compose: "按配料计算", web: "联网查询", model: "估算", manual: "手动" };
const per100 = (f: { kcal: number; protein: number; carb: number; fat: number }) => fixPer100({ kcal: f.kcal, protein: f.protein, carb: f.carb, fat: f.fat }, "food");

// 第 2 轮选择结果的校验和落地：foodId / dishId 不在该项候选里 → 退回 model；compose 的 part 不在候选里就丢掉，全部丢光退回 model
export function applyChoices(items: Round1Item[], cands: Candidates[], choice: unknown): Resolved[] {
  const picks: any[] = Array.isArray((choice as any)?.items) ? (choice as any).items : [];
  return items.map((it, i) => {
    const c = cands[i] ?? { foods: [], ingredientFoods: [], dishes: [] };
    const pick = picks.find((p) => p && Number(p.index) === i) ?? {};
    const base: Resolved = { ...it, source: "ai", dishId: null, foodId: null, basis: "model", basisLabel: LABEL.model, pendingSearch: false, ingredients: [], portions: it.portions };
    const out = (patch: Partial<Resolved>): Resolved => ({ ...base, ...patch, basisLabel: patch.basisLabel ?? LABEL[patch.basis ?? base.basis] });
    if (pick.use === "dish") {
      const d = c.dishes.find((x) => x.id === Number(pick.dishId));
      if (!d) return base;
      return out({ source: "dish", dishId: d.id, basis: "dish", grams: it.grams, kcalPer100g: d.kcalPer100g, proteinPer100g: d.proteinPer100g, carbPer100g: d.carbPer100g, fatPer100g: d.fatPer100g, portions: [{ label: "一份", grams: d.portionGrams }] });
    }
    if (pick.use === "food") {
      const f = c.foods.find((x) => x.id === pick.foodId);
      if (!f) return base;
      return out({ foodId: f.id, basis: "food", basisLabel: f.sourceLabel, ...per100(f), portions: f.portions, ingredients: [] });
    }
    if (pick.use === "compose") {
      const parts = ((Array.isArray(pick.parts) ? pick.parts : []) as any[]).map((p: any) => ({ f: c.ingredientFoods.find((x) => x.id === p?.foodId) ?? c.foods.find((x) => x.id === p?.foodId), grams: fixG(p?.grams) })).filter((p): p is { f: FoodHit; grams: number } => !!p.f);
      const per = parts.length ? composePer100(parts.map((p) => ({ grams: p.grams, per100: per100(p.f) }))) : null;
      if (!per) return base;
      const fixed = fixPer100(per, "food");
      return out({ kcalPer100g: fixed.kcal, proteinPer100g: fixed.protein, carbPer100g: fixed.carb, fatPer100g: fixed.fat, basis: "compose", ingredients: parts.map((p) => ({ name: p.f.nameZh ?? p.f.name, grams: p.grams })) });
    }
    if (pick.use === "search") return { ...base, pendingSearch: true };
    return base;
  });
}

export type Round1Item = Omit<DraftItem, "basis" | "basisLabel"> & { basis?: Basis; basisLabel?: string; portions?: Array<{ label: string; grams: number }> };
const fixG = (g: unknown) => { const n = Math.round(Number(g)); return Number.isFinite(n) && n >= 1 ? Math.min(n, 3000) : 0; };
