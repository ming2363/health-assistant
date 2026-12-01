export function scale(per100: number, grams: number): number {
  return Math.round(((per100 * grams) / 100) * 10) / 10;
}

type Item = { grams: number; kcal_per100g: number; protein_per100g: number; carb_per100g: number; fat_per100g: number };
const r1 = (n: number) => Math.round(n * 10) / 10;

export function itemTotals(items: Item[]) {
  let kcal = 0, protein = 0, carb = 0, fat = 0;
  for (const i of items) {
    kcal += (i.kcal_per100g * i.grams) / 100;
    protein += (i.protein_per100g * i.grams) / 100;
    carb += (i.carb_per100g * i.grams) / 100;
    fat += (i.fat_per100g * i.grams) / 100;
  }
  return { kcal: Math.round(kcal), protein: r1(protein), carb: r1(carb), fat: r1(fat) };
}

// 多条记录的合计：每条已保留一位小数，相加后浮点误差会露出来，这里再取整一次
export function sumTotals(list: Array<{ kcal: number; protein: number; carb: number; fat: number }>) {
  let kcal = 0, protein = 0, carb = 0, fat = 0;
  for (const t of list) { kcal += t.kcal; protein += t.protein; carb += t.carb; fat += t.fat; }
  return { kcal: Math.round(kcal), protein: r1(protein), carb: r1(carb), fat: r1(fat) };
}

type GramItem = { grams: number; gramDraft?: string };
// 输入框里是草稿：草稿是 1–3000 之间的数字时按草稿算（输入时实时更新），否则按已提交的克数
export function effectiveGrams(item: GramItem): number {
  const n = Number(item.gramDraft);
  return item.gramDraft !== undefined && item.gramDraft.trim() !== "" && Number.isFinite(n) && n >= 1 && n <= 3000 ? n : item.grams;
}
// 草稿落定：空或非数字恢复原值，其余取整并限制在 1–3000
export function settleGrams(item: GramItem): number {
  const raw = (item.gramDraft ?? "").trim();
  const n = Number(raw);
  return raw === "" || !Number.isFinite(n) ? item.grams : Math.min(3000, Math.max(1, Math.round(n)));
}
