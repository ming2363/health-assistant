import { pageUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { latestMealDateBefore, mealsBetween, type MealView } from "@/lib/server/repo/meals";
import { addDays, today } from "@/lib/server/time";
import { FoodClient } from "./FoodClient";

export default async function FoodPage() {
  const me = await pageUser("/food");
  const t = await loadToday(me.userId);
  const from = addDays(new Date(`${today()}T12:00:00+08:00`), -13);
  const fromDate = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Shanghai" }).format(from);
  const [meals, olderDate] = await Promise.all([mealsBetween(me.userId, fromDate, today()), latestMealDateBefore(me.userId, fromDate)]);
  return <FoodClient today={today()} meals={meals} olderDate={olderDate} budgetKcal={t.budget?.kcal ?? 0} leftKcal={t.leftKcal} />;
}
