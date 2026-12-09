// 运动看板统计：自然周（周一起）/自然月/自然年，与上一自然期对比
export type WRow = { date: string; kind: string; minutes: number; kcal: number };
export type Range = "week" | "month" | "year";
export type Period = { from: string; to: string; prevFrom: string; prevTo: string; label: string; prevLabel: string };

const pad2 = (n: number) => String(n).padStart(2, "0");
const fmt = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

export function periodOf(range: Range, today: string): Period {
  const d = new Date(`${today}T00:00:00`);
  if (range === "week") {
    const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const prevMon = new Date(mon); prevMon.setDate(mon.getDate() - 7);
    const prevSun = new Date(mon); prevSun.setDate(mon.getDate() - 1);
    return { from: fmt(mon), to: today, prevFrom: fmt(prevMon), prevTo: fmt(prevSun), label: "本周", prevLabel: "上周" };
  }
  if (range === "month") {
    const first = new Date(d.getFullYear(), d.getMonth(), 1);
    const prevFirst = new Date(d.getFullYear(), d.getMonth() - 1, 1);
    const prevLast = new Date(d.getFullYear(), d.getMonth(), 0);
    return { from: fmt(first), to: today, prevFrom: fmt(prevFirst), prevTo: fmt(prevLast), label: "本月", prevLabel: "上月" };
  }
  const first = new Date(d.getFullYear(), 0, 1);
  const prevFirst = new Date(d.getFullYear() - 1, 0, 1);
  const prevLast = new Date(d.getFullYear() - 1, 11, 31);
  return { from: fmt(first), to: today, prevFrom: fmt(prevFirst), prevTo: fmt(prevLast), label: "今年", prevLabel: "去年" };
}

export const inRange = <T extends WRow>(rows: T[], from: string, to: string) => rows.filter((r) => r.date >= from && r.date <= to);

export function stats(rows: WRow[]) {
  return {
    count: rows.length,
    minutes: rows.reduce((s, r) => s + r.minutes, 0),
    kcal: rows.reduce((s, r) => s + r.kcal, 0),
    activeDays: new Set(rows.map((r) => r.date)).size,
  };
}

// 连续运动天数：今天没练则从昨天往回数
export function streak(rows: WRow[], today: string): number {
  const days = new Set(rows.map((r) => r.date));
  const d = new Date(`${today}T00:00:00`);
  if (!days.has(fmt(d))) d.setDate(d.getDate() - 1);
  let n = 0;
  while (days.has(fmt(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

export function kindShare(rows: WRow[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.kind, (m.get(r.kind) ?? 0) + r.minutes);
  const total = [...m.values()].reduce((a, b) => a + b, 0) || 1;
  return [...m.entries()].map(([kind, minutes]) => ({ kind, minutes, pct: Math.round((minutes / total) * 100) })).sort((a, b) => b.minutes - a.minutes);
}

export function dayBars(rows: WRow[]) {
  const m = new Map<string, number>();
  for (const r of rows) m.set(r.date, (m.get(r.date) ?? 0) + r.minutes);
  return [...m.entries()].map(([date, y]) => ({ date, y })).sort((a, b) => a.date.localeCompare(b.date));
}

// 年视图按月聚合，date 传月初供 BarChart 定位
export function monthBars(rows: WRow[]) {
  const m = new Map<string, number>();
  for (const r of rows) { const k = `${r.date.slice(0, 7)}-01`; m.set(k, (m.get(k) ?? 0) + r.minutes); }
  return [...m.entries()].map(([date, y]) => ({ date, y })).sort((a, b) => a.date.localeCompare(b.date));
}
