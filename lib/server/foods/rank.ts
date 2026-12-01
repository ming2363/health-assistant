export type FoodRow = { id: string; source: string; name: string; nameZh: string | null; nameEn: string | null; kind: "food" | "dish"; score: number };

const CN = new Set(["cn_dish", "cn_fct6", "tw_fda", "sg_hawker"]);
const hasCjk = (s: string) => /[一-鿿]/.test(s);

// 拆出主名和别名：「番茄［西红柿、洋芋］」主名是「番茄」，别名是「西红柿」「洋芋」；圆括号里是做法、含脂等说明，不算别名
const splitName = (s: string) => {
  const aliases: string[] = [];
  const main = s.replace(/[［\[]([^［\]］\]]*)[］\]]/g, (_, inner: string) => { aliases.push(...inner.split(/[、，,]/).map((a) => a.trim()).filter(Boolean)); return ""; })
    .replace(/[（(][^（）()]*[）)]/g, "").trim();
  // 原名任意一个括号里含「代表值」的，是该食物的标准条目（如「鸡蛋（代表值）」「猪肉（代表值，fat30g）」）
  const representative = /[（(［\[][^（）()［\]］]*代表值/.test(s);
  return { main, aliases, representative };
};

// 分数越大越靠前：完全同名 > 「关键词（代表值）」> 名称以关键词开头 > 全文得分；中文关键词时中文来源加分；想找成品菜时 dish 加分；名称越短越好
export function rankFoods(q: string, rows: FoodRow[], opts: { preferDish?: boolean } = {}): FoodRow[] {
  const key = q.trim().toLowerCase();
  const max = Math.max(...rows.map((r) => r.score), 1);
  const value = (r: FoodRow) => {
    const raw = [r.nameZh, r.name, r.nameEn].filter(Boolean).map((n) => n!.toLowerCase());
    const parts = raw.map(splitName);
    const names = parts.map((p) => p.main);
    return (raw.some((n) => n === key) ? 100 : 0)
      + (parts.some((p) => p.main === key || p.aliases.some((a) => a === key)) ? 80 : 0)
      + (parts.some((p) => p.main === key && p.representative) ? 60 : 0)
      + (names.some((n) => n.startsWith(key)) ? 40 : 0)
      + (r.score / max) * 30
      + (hasCjk(key) && CN.has(r.source) ? 10 : 0)
      + (opts.preferDish && r.kind === "dish" ? 8 : 0)
      - Math.min((r.nameZh ?? r.name).length, 60) * 0.1;
  };
  return [...rows].sort((a, b) => value(b) - value(a));
}
