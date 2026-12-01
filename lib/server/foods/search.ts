import { database } from "../db";
import { rankFoods, type FoodRow } from "./rank";
import { mergePortions, type Portion } from "./portions";

const SOURCE_LABEL: Record<string, string> = {
  cn_dish: "中式菜谱计算", cn_fct6: "中国食物成分表", tw_fda: "台湾食品成分库", sg_hawker: "新马常见餐",
  us_fndds: "美国食物库", us_sr: "美国食物库", us_foundation: "美国食物库", jp_mext: "日本食品成分表", uk_cofid: "英国食物成分库", au_afcd: "澳大利亚食物库",
};

export type FoodHit = {
  id: string; source: string; sourceLabel: string; name: string; nameZh: string | null; nameEn: string | null; kind: "food" | "dish";
  kcal: number; protein: number; fat: number; carb: number; portions: Portion[]; recipe: { ingredients: [string, number][] } | null;
};

const parse = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);

// 关键词切成能对上名字的碎片：中日韩文取相邻两字，拉丁词按整词
const keyTokens = (key: string) => {
  const out = new Set<string>();
  for (const w of key.toLowerCase().split(/[^a-z0-9一-鿿]+/)) {
    for (let i = 0; i < w.length - 1 && i < 30; i++) if (/[一-鿿]{2}/.test(w.slice(i, i + 2))) out.add(w.slice(i, i + 2));
    if (/^[a-z0-9]{2,}$/.test(w)) out.add(w);
  }
  return [...out];
};

// SQL 只负责召回（ngram 全文索引；单字关键词搜不到，改用 LIKE），排序交给 rankFoods
export async function searchFoods(q: string, opts: { limit?: number; preferDish?: boolean; ingredient?: boolean } = {}): Promise<FoodHit[]> {
  const key = q.trim();
  if (!key) return [];
  // 配料检索在 SQL 里就排除成品菜：全文前 50 条可能全是「青椒肉丝」这类菜，取完再过滤就空了
  const notDish = opts.ingredient ? " AND kind <> 'dish'" : "";
  const [rows] = key.length === 1
    ? await database().query<any[]>(`SELECT id, source, name, name_zh, name_en, kind, 1 AS score FROM foods WHERE (name LIKE ? OR name_zh LIKE ?)${notDish} LIMIT 50`, [`%${key}%`, `%${key}%`])
    : await database().query<any[]>(`SELECT id, source, name, name_zh, name_en, kind, MATCH(search_text) AGAINST(? IN NATURAL LANGUAGE MODE) AS score FROM foods WHERE MATCH(search_text) AGAINST(? IN NATURAL LANGUAGE MODE)${notDish} ORDER BY score DESC LIMIT 50`, [key, key]);
  // 全文索引会按碎片召回弱相关条目，名字里一个碎片都没有的不算命中
  const tokens = keyTokens(key);
  // 配料模式已经在 SQL 里排除了成品菜，全文召回的弱相关原料也算命中（「青椒」只能召回「甜椒(青皮)」，名字里没有「青椒」两个字）
  const hits = (rows as FoodRow[]).filter((r) => {
    if (opts.ingredient && r.kind === "dish") return false;
    if (opts.ingredient) return true;
    const names = [r.nameZh, r.name, r.nameEn].filter(Boolean).map((n) => n!.toLowerCase());
    return names.some((n) => n.includes(key.toLowerCase()) || tokens.some((t) => n.includes(t)));
  });
  const ranked = rankFoods(key, hits).slice(0, opts.limit ?? 20);
  if (!ranked.length) return [];
  return loadHits(ranked);
}

// 按 id 取条目，字段和 searchFoods 一样，按传入顺序返回；库里没有的 id 跳过
export async function getFoodsByIds(ids: string[]): Promise<FoodHit[]> {
  if (!ids.length) return [];
  const [rows] = await database().query<any[]>("SELECT id, source, name, name_zh, name_en, kind, 1 AS score FROM foods WHERE id IN (?)", [ids]);
  const byId = new Map((rows as FoodRow[]).map((r) => [r.id, r]));
  return loadHits(ids.flatMap((id) => byId.get(id) ?? []));
}

// 把排序后的行补上营养、份量和菜谱，组装成前端用的 FoodHit
async function loadHits(ranked: FoodRow[]): Promise<FoodHit[]> {
  if (!ranked.length) return [];
  const [full] = await database().query<any[]>("SELECT id, kcal, protein, fat, carb, portions, recipe FROM foods WHERE id IN (?)", [ranked.map((r) => r.id)]);
  const byId = new Map(full.map((r) => [r.id, r]));
  return ranked.map((r) => {
    const f = byId.get(r.id)!;
    const portions = f.portions ? (parse(f.portions) as Portion[]) : null;
    return {
      id: r.id, source: r.source, sourceLabel: SOURCE_LABEL[r.source] ?? r.source, name: r.name, nameZh: r.nameZh ?? r.name, nameEn: r.nameEn, kind: r.kind,
      kcal: Number(f.kcal), protein: Number(f.protein), fat: Number(f.fat), carb: Number(f.carb), portions: mergePortions(portions, r.nameZh ?? r.name),
      recipe: f.recipe ? parse(f.recipe) : null,
    };
  });
}
