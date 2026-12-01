import data from "@/foodlib/portions_cn.json";

export type Portion = { label: string; grams: number };

// 按名称命中 portions_cn.json 的第一条（含 keywords 任一、且不含 exclude 任一）
export function cnPortions(name: string): Portion[] {
  const hit = data.items.find((it) => it.keywords.some((k) => name.includes(k)) && !it.exclude?.some((x) => name.includes(x)));
  return hit ? hit.portions : [];
}

// 确认页用：库条目自带份量在前、中式份量在后，按克数去重，最多 4 个
export function mergePortions(fromFood: Portion[] | null, name: string): Portion[] {
  const seen = new Set<number>();
  const out: Portion[] = [];
  for (const p of [...(fromFood ?? []), ...cnPortions(name)]) {
    if (seen.has(p.grams) || !(p.grams > 0)) continue;
    seen.add(p.grams);
    out.push(p);
    if (out.length === 4) break;
  }
  return out;
}
