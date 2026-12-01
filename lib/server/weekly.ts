import { z } from "zod";
import { aiChat } from "./toolbox";
import { HttpError } from "./errors";
import { weightSeries } from "./repo/weights";
import { mealsBetween } from "./repo/meals";
import { activitySeries, sleepSeries } from "./repo/metrics";
import { workoutsBetween } from "./repo/manual";
import { loadToday } from "./today";
import { weekDays } from "@/lib/calc/week";
import { sumTotals } from "@/lib/calc/nutrition";

export type WeekStats = {
  start: string; end: string; recordedDays: number; avgKcal: number | null; budgetKcal: number | null; daily: Array<{ date: string; kcal: number }>;
  weightStart: number | null; weightEnd: number | null; weightChange: number | null; avgSleepMin: number | null; avgBedTime: string | null; avgSteps: number | null; workoutMinutes: number;
};
const avg = (xs: number[]) => (xs.length ? Math.round(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

// 跨午夜的入睡时间取圆形均值：12 点前视为凌晨（+24h）
function avgClock(ts: string[]): string | null {
  if (!ts.length) return null;
  const m = ts.map((t) => { const [h, mm] = t.split(":").map(Number) as [number, number]; return (h < 12 ? h + 24 : h) * 60 + mm; });
  const a = Math.round(m.reduce((x, y) => x + y, 0) / m.length) % 1440;
  return `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
}

export async function computeWeekStats(userId: number, start: string): Promise<WeekStats> {
  const days = weekDays(start);
  const end = days[6]!;
  const meals = await mealsBetween(userId, start, end);
  const daily = days.map((d) => ({ date: d, kcal: sumTotals(meals.filter((m) => m.date === d).map((m) => m.totals)).kcal }));
  const recorded = daily.filter((d) => d.kcal > 0);
  const w = await weightSeries(userId, start, end);
  const sleeps = await sleepSeries(userId, start, end);
  const acts = await activitySeries(userId, start, end);
  const t = await loadToday(userId, end);
  return {
    start, end, recordedDays: recorded.length, avgKcal: avg(recorded.map((d) => d.kcal)), budgetKcal: t.budget?.kcal ?? null, daily,
    weightStart: w[0]?.kg ?? null, weightEnd: w.at(-1)?.kg ?? null, weightChange: w.length >= 2 ? Math.round((w.at(-1)!.kg - w[0]!.kg) * 10) / 10 : null,
    avgSleepMin: avg(sleeps.map((s) => s.totalMin)), avgBedTime: avgClock(sleeps.map((s) => s.bedTime).filter((x): x is string => !!x)),
    avgSteps: avg(acts.map((a) => a.steps).filter((x): x is number => x != null)),
    workoutMinutes: (await workoutsBetween(userId, start, end)).reduce((s, x) => s + x.minutes, 0),
  };
}

const Out = z.object({ items: z.array(z.object({ title: z.string().min(2).max(20), detail: z.string().min(4).max(120) })).min(3).max(4) });

export async function generateWeekNotes(userId: number, stats: WeekStats, prev: WeekStats | null) {
  const out = await aiChat(userId, {
    purpose: "text", responseFormat: "json", maxTokens: 800,
    messages: [
      { role: "system", content: "你是用户的私人健康顾问。根据本周与上周数据写 3–4 条周报要点：每条短标题（不超过 12 字）+ 一句具体说明（引用数字、与上周对比）。最后一条标题固定为「下周先做一件事」，只给一件最容易做到的事。语气平实，不用感叹号。只输出 JSON：{\"items\":[{\"title\":\"\",\"detail\":\"\"}]}" },
      { role: "user", content: JSON.stringify({ thisWeek: stats, lastWeek: prev }) },
    ],
  });
  try {
    return Out.parse(JSON.parse(out.content)).items;
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}
