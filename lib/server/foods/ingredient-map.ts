import map from "@/foodlib/ingredient_map.json";

// 「原料叫法 → 食物库条目」对照表，和中式菜品库算菜谱时用的同一份（foodlib/ingredient_map.json）
type Rule = { keywords: string[]; food: string; factor?: number; edible?: number };
// 全部规则都参与匹配：zero、water 的规则要照常命中，否则「鸡汤」「肉汤」会掉到「鸡」「肉」那些更短的规则上，对到生肉
const rules = map.items as Rule[];

// 和 foodlib/dishes.py 的 lookup 一致：名字（忽略大小写）包含某条规则的任一关键词就算命中，多条命中取关键词最长的那条
export function mapIngredient(name: string): string | null {
  const n = name.trim().toLowerCase();
  if (!n) return null;
  let best: { len: number; rule: Rule } | null = null;
  for (const r of rules) {
    for (const k of r.keywords) {
      if (n.includes(k.toLowerCase()) && (best === null || k.length > best.len)) best = { len: k.length, rule: r };
    }
  }
  // zero（盐、高汤）、water（清水）、带 factor 的（水淀粉、蛋清）都不能直接当一条原料用，命中后返回 null 让检索走别的路
  return best && best.rule.food !== "zero" && best.rule.food !== "water" && !("factor" in best.rule) ? best.rule.food : null;
}
