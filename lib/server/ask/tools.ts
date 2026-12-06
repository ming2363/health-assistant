import { sumTotals } from "@/lib/calc/nutrition";
import { getProfile } from "../repo/profile";
import { getGoal } from "../repo/goal";
import { latestWeight, weightSeries } from "../repo/weights";
import { activitySeries, latestBody, sleepSeries } from "../repo/metrics";
import { mealsBetween } from "../repo/meals";
import { manualBetween, workoutsBetween } from "../repo/manual";
import { waterOfDay } from "../repo/water";
import { getCheckup, listCheckups } from "../repo/checkups";
import { addDays, today } from "../time";
import { goalProgress } from "@/lib/calc/goal";
import { formatMinutes } from "@/lib/calc/format";

const dayBefore = (date: string, n: number) => today(addDays(new Date(`${date}T12:00:00+08:00`), -n));
const avg = (xs: number[]) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 10) / 10 : null);
// 把 "HH:mm" 入睡时间折算为相对午夜的分钟（凌晨记为 24 点之后）再求平均
const avgBedTime = (ts: string[]) => {
  if (!ts.length) return null;
  const mins = ts.map((t) => { const [h, m] = t.split(":").map(Number) as [number, number]; return (h < 12 ? h + 24 : h) * 60 + m; });
  const a = Math.round(mins.reduce((x, y) => x + y, 0) / mins.length) % (24 * 60);
  return `${String(Math.floor(a / 60)).padStart(2, "0")}:${String(a % 60).padStart(2, "0")}`;
};

export async function weightTrend(userId: number, days: number, date = today()) {
  const s = await weightSeries(userId, dayBefore(date, days - 1), date);
  return { days, points: s, change: s.length >= 2 ? Math.round((s.at(-1)!.kg - s[0]!.kg) * 10) / 10 : null };
}

export async function sleepSummary(userId: number, days: number, date = today()) {
  const s = await sleepSeries(userId, dayBefore(date, days - 1), date);
  return {
    days, nights: s.length, avgTotal: avg(s.map((x) => x.totalMin)) != null ? formatMinutes(Math.round(avg(s.map((x) => x.totalMin))!)) : null,
    avgBedTime: avgBedTime(s.map((x) => x.bedTime).filter((x): x is string => !!x)), avgScore: avg(s.map((x) => x.score).filter((x): x is number => x != null)),
    lastNight: s.at(-1) ?? null,
  };
}

export async function activitySummary(userId: number, days: number, date = today()) {
  const s = await activitySeries(userId, dayBefore(date, days - 1), date);
  return { days, avgSteps: avg(s.map((x) => x.steps).filter((x): x is number => x != null)), avgActiveKcal: avg(s.map((x) => x.activeKcal).filter((x): x is number => x != null)), avgRestingHr: avg(s.map((x) => x.restingHr).filter((x): x is number => x != null)), avgSpo2: avg(s.map((x) => x.avgSpo2).filter((x): x is number => x != null)), days_: s };
}

export async function nutritionSummary(userId: number, days: number, date = today()) {
  const meals = await mealsBetween(userId, dayBefore(date, days - 1), date);
  const byDay = new Map<string, { kcal: number; protein: number; carb: number; fat: number }>();
  for (const m of meals) {
    byDay.set(m.date, sumTotals([...(byDay.has(m.date) ? [byDay.get(m.date)!] : []), m.totals]));
  }
  const v = [...byDay.values()];
  return { days, recordedDays: v.length, avgKcal: avg(v.map((x) => x.kcal)), avgProtein: avg(v.map((x) => x.protein)), avgCarb: avg(v.map((x) => x.carb)), avgFat: avg(v.map((x) => x.fat)) };
}

// 建议与问答共用的数据快照：小体量、只含汇总
export async function buildHealthSnapshot(userId: number, date = today()) {
  const [profile, goal, weight, body] = await Promise.all([getProfile(userId), getGoal(userId), latestWeight(userId), latestBody(userId)]);
  const from = dayBefore(date, 6);
  const manual = await manualBetween(userId, from, date);
  return {
    date, profile, goal: goal && weight ? { ...goal, ...goalProgress(goal, weight.kg, date) } : goal, currentWeight: weight,
    weight30: await weightTrend(userId, 30, date), body: body?.data ?? null,
    sleep7: await sleepSummary(userId, 7, date), activity7: await activitySummary(userId, 7, date), nutrition7: await nutritionSummary(userId, 7, date),
    manual7: { bp: manual.filter((r) => r.type === "bp"), glucose: manual.filter((r) => r.type === "glucose"), waist: manual.filter((r) => r.type === "waist"), workouts: await workoutsBetween(userId, from, date) },
    waterToday: (await waterOfDay(userId, date)).total,
  };
}

const daysParam = { type: "object", properties: { days: { type: "integer", minimum: 1, maximum: 90, description: "最近多少天，默认 7" } } };
export const TOOLS = [
  { type: "function", function: { name: "get_profile", description: "健康档案、减重目标与进度、当前体重", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "get_weight_trend", description: "最近 N 天体重变化", parameters: daysParam } },
  { type: "function", function: { name: "get_body_composition", description: "最近一次体脂秤测量的身体成分（体脂率、肌肉量、内脏脂肪、基础代谢等）", parameters: { type: "object", properties: {} } } },
  { type: "function", function: { name: "get_sleep", description: "最近 N 天睡眠：平均时长、平均入睡时间、评分、昨晚分期", parameters: daysParam } },
  { type: "function", function: { name: "get_activity", description: "最近 N 天步数、活动消耗、静息心率、血氧、压力", parameters: daysParam } },
  { type: "function", function: { name: "get_meals", description: "最近 N 天每一餐吃了什么（按天列出）", parameters: daysParam } },
  { type: "function", function: { name: "get_nutrition_summary", description: "最近 N 天平均每日热量与三大营养素", parameters: daysParam } },
  { type: "function", function: { name: "get_manual_metrics", description: "最近 N 天手动记录的血压、血糖、腰围和运动", parameters: daysParam } },
  { type: "function", function: { name: "get_checkups", description: "最近两份体检报告的指标与异常项", parameters: { type: "object", properties: {} } } },
];

const clampDays = (args: string) => { try { const d = Number(JSON.parse(args || "{}").days ?? 7); return Math.min(90, Math.max(1, Math.round(d) || 7)); } catch { return 7; } };

export async function runTool(userId: number, name: string, args: string) {
  const days = clampDays(args);
  switch (name) {
    case "get_profile": {
      const s = await buildHealthSnapshot(userId);
      return { result: { profile: s.profile, goal: s.goal, currentWeight: s.currentWeight }, step: "健康档案与目标", ref: { label: "我的档案", href: "/me" } };
    }
    case "get_weight_trend":
      return { result: await weightTrend(userId, days), step: `近 ${days} 天体重`, ref: { label: `近 ${days} 天体重`, href: "/data#weight" } };
    case "get_body_composition":
      return { result: await latestBody(userId), step: "最近一次身体成分", ref: { label: "身体成分", href: "/data#body" } };
    case "get_sleep":
      return { result: await sleepSummary(userId, days), step: `近 ${days} 天睡眠`, ref: { label: `近 ${days} 天睡眠`, href: "/data#sleep" } };
    case "get_activity":
      return { result: await activitySummary(userId, days), step: `近 ${days} 天活动与心率`, ref: { label: "活动与心率", href: "/data#heart" } };
    case "get_meals": {
      const meals = await mealsBetween(userId, dayBefore(today(), days - 1), today());
      return { result: meals.map((m) => ({ date: m.date, meal: m.mealType, foods: m.items.map((i) => `${i.name} ${i.grams}g`), kcal: m.totals.kcal })), step: `近 ${days} 天饮食记录`, ref: { label: "饮食记录", href: "/food" } };
    }
    case "get_nutrition_summary":
      return { result: await nutritionSummary(userId, days), step: `近 ${days} 天营养摄入`, ref: { label: "饮食记录", href: "/food" } };
    case "get_manual_metrics": {
      const from = dayBefore(today(), days - 1);
      const rows = await manualBetween(userId, from, today());
      return {
        result: { bp: rows.filter((r) => r.type === "bp"), glucose: rows.filter((r) => r.type === "glucose"), waist: rows.filter((r) => r.type === "waist"), workouts: await workoutsBetween(userId, from, today()) },
        step: `近 ${days} 天血压血糖与运动`, ref: { label: "手动记录", href: "/data#manual" },
      };
    }
    case "get_checkups": {
      const list = (await listCheckups(userId)).filter((c) => c.status === "done").slice(0, 2);
      const [a, b] = await Promise.all(list.map((c) => getCheckup(userId, c.id)));
      const pick = (c: Awaited<ReturnType<typeof getCheckup>>) => (c ? { reportDate: c.reportDate, abnormal: c.items.filter((i) => i.flag), items: c.items } : null);
      return { result: { latest: pick(a ?? null), previous: b ? { reportDate: b.reportDate, abnormal: b.items.filter((i) => i.flag) } : null }, step: "体检报告", ref: { label: "体检报告", href: "/checkup" } };
    }
    default:
      return { result: { error: "未知工具" }, step: "查询", ref: { label: "数据", href: "/data" } };
  }
}
