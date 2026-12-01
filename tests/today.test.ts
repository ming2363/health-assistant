import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { addWater } from "@/lib/server/repo/water";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { mergeActivity, upsertSleep } from "@/lib/server/repo/metrics";
import { loadToday } from "@/lib/server/today";

describe("今日聚合", () => {
  beforeEach(resetDb);

  it("未建档时 hasProfile 为 false", async () => {
    const t = await loadToday(7, "2026-11-28");
    expect(t.hasProfile).toBe(false);
    expect(t.budget).toBeNull();
  });

  it("预算、已吃、活动消耗、剩余、睡眠、喝水", async () => {
    await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
    await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
    await upsertWeight(7, "2026-11-28", 75.6);
    await createSavedMeal(7, { date: "2026-11-28", mealType: "breakfast", items: [{ name: "小米粥", grams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "dish", dishId: null, edited: false, pickedFromLibrary: false }] });
    await mergeActivity(7, "2026-11-28", { steps: 6842, activeKcal: 286 }, null);
    await upsertSleep(7, "2026-11-28", { totalMin: 538, score: 81 }, null);
    await addWater(7, "2026-11-28", 250);
    const t = await loadToday(7, "2026-11-28");
    expect(t.goal).toMatchObject({ passedDays: 58, remainingDays: 82, lostKg: 4.4 });
    expect(t.eaten.kcal).toBe(138);
    expect(t.burnKcal).toBe(286);
    expect(t.leftKcal).toBe(t.budget!.kcal + 286 - 138);
    expect(t.water.total).toBe(250);
    expect(t.water.goal).toBe(t.budget!.waterMl);
    expect(t.sleep?.totalMin).toBe(538);
  });
});
