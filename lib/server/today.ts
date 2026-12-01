import { planBudget, type Budget } from "@/lib/calc/budget";
import { goalProgress } from "@/lib/calc/goal";
import { getProfile, type Profile } from "./repo/profile";
import { getGoal, type Goal } from "./repo/goal";
import { latestWeight } from "./repo/weights";
import { waterOfDay } from "./repo/water";
import { mealsOfDay, type MealView } from "./repo/meals";
import { workoutKcalOfDay } from "./repo/manual";
import { activityOfDay, latestBody, sleepSeries, type ActivityData, type BodyData, type SleepData } from "./repo/metrics";
import { addDays, today as todayStr } from "./time";
import { sumTotals } from "@/lib/calc/nutrition";

export type Today = {
  date: string; hasProfile: boolean; profile: Profile | null; budget: Budget | null; goal: (Goal & ReturnType<typeof goalProgress>) | null;
  currentWeight: { date: string; kg: number } | null; eaten: { kcal: number; protein: number; carb: number; fat: number };
  burnKcal: number; leftKcal: number; meals: MealView[]; water: { total: number; logs: Array<{ id: number; ml: number; time: string }>; goal: number };
  body: BodyData | null; sleep: (SleepData & { date: string }) | null; activity: ActivityData | null;
};

export async function loadToday(userId: number, date: string = todayStr()): Promise<Today> {
  const [profile, goal, weight, meals, water, activity, body, workoutKcal] = await Promise.all([
    getProfile(userId), getGoal(userId), latestWeight(userId), mealsOfDay(userId, date), waterOfDay(userId, date), activityOfDay(userId, date), latestBody(userId),
    workoutKcalOfDay(userId, date),
  ]);
  const yesterday = todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -1));
  const sleeps = await sleepSeries(userId, yesterday, date);
  const eaten = sumTotals(meals.map((m) => m.totals));
  const burnKcal = (activity?.activeKcal ?? 0) + workoutKcal;
  const progress = goal && weight ? { ...goal, ...goalProgress(goal, weight.kg, date) } : null;
  const budget = profile && goal && weight
    ? planBudget({ sex: profile.sex, birthday: profile.birthday, heightCm: profile.heightCm, activity: profile.activity, currentWeight: weight.kg, targetWeight: goal.targetWeight, remainingDays: Math.max(1, progress!.remainingDays), date, kcalOverride: profile.kcalOverride, waterOverride: profile.waterOverride })
    : null;
  return {
    date, hasProfile: !!budget, profile, budget, goal: progress, currentWeight: weight, eaten, burnKcal,
    leftKcal: budget ? budget.kcal + burnKcal - eaten.kcal : 0, meals,
    water: { ...water, goal: budget?.waterMl ?? 0 }, body: body?.data ?? null, sleep: sleeps.at(-1) ?? null, activity,
  };
}
