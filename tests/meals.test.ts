import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { createDish, embeddingPool, listDishes } from "@/lib/server/repo/dishes";
import { confirmMeal, createMealDraft, createSavedMeal, markMeal, mealsOfDay, deleteMeal } from "@/lib/server/repo/meals";

const base = { kcalPer100g: 110, proteinPer100g: 5, carbPer100g: 15, fatPer100g: 3, dishId: null, edited: false, pickedFromLibrary: false };

describe("保存餐食", () => {
  beforeEach(resetDb);

  it("识别后改餐次和日期，确认后以新值保存", async () => {
    const id = await createMealDraft(7, { date: "2026-11-28", mealType: "lunch", photoPath: null, text: "x" });
    await markMeal(7, id, "pending_confirm", null, [0.5, 0.5, 0]);
    await confirmMeal(7, id, [{ ...base, name: "米饭", grams: 200, source: "ai" }], { date: "2026-11-30", mealType: "dinner" });
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(0);
    const [m] = await mealsOfDay(7, "2026-11-30");
    expect(m!.mealType).toBe("dinner");
    expect(m!.items.map((i) => i.name)).toEqual(["米饭"]);
  });

  it("改过的与手动加的进我的菜品，原样的不进", async () => {
    const id = await createMealDraft(7, { date: "2026-11-28", mealType: "lunch", photoPath: null, text: "x" });
    await confirmMeal(7, id, [
      { ...base, name: "牛肉面", grams: 225, source: "ai", edited: true },
      { ...base, name: "卤蛋", grams: 50, source: "ai" },
      { ...base, name: "辣椒油", grams: 10, source: "manual" },
    ]);
    expect((await listDishes(7)).map((d) => d.name).sort()).toEqual(["牛肉面", "辣椒油"]);
    const [m] = await mealsOfDay(7, "2026-11-28");
    expect(m!.totals.kcal).toBe(Math.round((110 * 285) / 100));
    expect(m!.items).toHaveLength(3);
  });

  it("从库中手动选择的菜品：使用次数 +1，照片追加为参考图", async () => {
    const dishId = await createDish(7, { name: "小米粥", portionGrams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "photo" });
    const id = await createMealDraft(7, { date: "2026-11-28", mealType: "breakfast", photoPath: "7/2026/11/p.jpg", text: null });
    await markMeal(7, id, "pending_confirm", null, [0.5, 0.5, 0]);
    await confirmMeal(7, id, [{ ...base, name: "小米粥", grams: 300, kcalPer100g: 46, source: "dish", dishId, pickedFromLibrary: true }]);
    expect((await listDishes(7))[0]!.useCount).toBe(1);
    expect(await embeddingPool(7)).toEqual([{ dishId, vector: [0.5, 0.5, 0] }]);
  });

  it("从我的菜品直接记录，不经过 AI；只能删自己的", async () => {
    const id = await createSavedMeal(7, { date: "2026-11-28", mealType: "snack", items: [{ ...base, name: "苹果", grams: 220, kcalPer100g: 52, source: "dish" }] });
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(1);
    expect(await mealsOfDay(8, "2026-11-28")).toHaveLength(0);
    await deleteMeal(8, id);
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(1);
    await deleteMeal(7, id);
    expect(await mealsOfDay(7, "2026-11-28")).toHaveLength(0);
  });
});
