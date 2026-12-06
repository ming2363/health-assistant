import { describe, expect, it } from "vitest";
import { ageOn, bmr, planBudget } from "@/lib/calc/budget";
import { goalProgress } from "@/lib/calc/goal";
import { effectiveGrams, itemTotals, scale, settleGrams, sumTotals } from "@/lib/calc/nutrition";
import { mealTypeAt } from "@/lib/calc/meal-type";
import { formatMinutes } from "@/lib/calc/format";

describe("热量预算", () => {
  it("年龄按生日计算", () => {
    expect(ageOn("1996-05-15", "2026-05-14")).toBe(29);
    expect(ageOn("1996-05-15", "2026-05-15")).toBe(30);
  });

  it("Mifflin-St Jeor", () => {
    expect(bmr("male", 80, 175, 30)).toBe(1748.75);
    expect(bmr("female", 60, 165, 30)).toBe(1320.25);
  });

  it("按剩余天数计算每周减重与预算（男 30 岁 175cm 80kg 轻度，140 天减 10kg）", () => {
    const b = planBudget({ sex: "male", birthday: "1996-05-15", heightCm: 175, activity: 1.375, currentWeight: 80, targetWeight: 70, remainingDays: 140, date: "2026-11-28" });
    expect(b.tdee).toBe(2405);
    expect(b.weeklyLossKg).toBe(0.5);
    expect(b.deficit).toBe(550);
    expect(b.kcalAuto).toBe(1855);
    expect(b.proteinG).toBe(96);
    expect(b.fatG).toBe(52);
    expect(b.carbG).toBe(252);
    expect(b.waterMl).toBe(2400);
  });

  it("多条记录合计：三位营养素保留一位小数，不露浮点误差", () => {
    const s = sumTotals([{ kcal: 174, protein: 3.9, carb: 38.9, fat: 0.5 }, { kcal: 106, protein: 5.2, carb: 51.8, fat: 0.6 }]);
    expect(s.carb).toBe(90.7);
    expect(s).toEqual({ kcal: 280, protein: 9.1, carb: 90.7, fat: 1.1 });
    expect(sumTotals([])).toEqual({ kcal: 0, protein: 0, carb: 0, fat: 0 });
  });

  it("下限、维持体重与手动覆盖", () => {
    const f = planBudget({ sex: "female", birthday: "1996-01-01", heightCm: 158, activity: 1.2, currentWeight: 52, targetWeight: 45, remainingDays: 30, date: "2026-11-28" });
    expect(f.kcalAuto).toBe(1200);
    const keep = planBudget({ sex: "male", birthday: "1996-01-01", heightCm: 175, activity: 1.375, currentWeight: 70, targetWeight: 72, remainingDays: 100, date: "2026-11-28" });
    expect(keep.deficit).toBe(0);
    const o = planBudget({ sex: "male", birthday: "1996-01-01", heightCm: 175, activity: 1.375, currentWeight: 80, targetWeight: 70, remainingDays: 140, date: "2026-11-28", kcalOverride: 1700, waterOverride: 2000 });
    expect([o.kcal, o.waterMl]).toEqual([1700, 2000]);
  });
});

describe("目标进度", () => {
  it("第 58 天、已减 4.4、完成 44%", () => {
    const p = goalProgress({ startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 }, 75.6, "2026-11-28");
    expect(p).toEqual({ passedDays: 58, remainingDays: 82, lostKg: 4.4, percent: 44, endDate: "2027-02-18" });
  });

  it("体重反弹时已减为 0；超期剩余为 0", () => {
    const p = goalProgress({ startDate: "2026-01-01", startWeight: 80, targetWeight: 70, planDays: 30 }, 81, "2026-11-28");
    expect([p.lostKg, p.percent, p.remainingDays]).toEqual([0, 0, 0]);
  });

  it("非法或空开始日期与异常天数不抛 RangeError", () => {
    const empty = goalProgress({ startDate: "", startWeight: 75.5, targetWeight: 65, planDays: 140 }, 75.5, "2026-12-05");
    expect(empty).toEqual({ passedDays: 0, remainingDays: 140, lostKg: 0, percent: 0, endDate: "" });
    const bad = goalProgress({ startDate: "2026-02-31", startWeight: 75.5, targetWeight: 65, planDays: Number.NaN }, 75.5, "2026-12-05");
    expect(bad).toEqual({ passedDays: 0, remainingDays: 0, lostKg: 0, percent: 0, endDate: "" });
  });
});

describe("营养与餐次", () => {
  it("按克数换算并合计", () => {
    expect(scale(110, 225)).toBe(247.5);
    expect(itemTotals([
      { grams: 225, kcal_per100g: 110, protein_per100g: 5.2, carb_per100g: 15.1, fat_per100g: 3 },
      { grams: 50, kcal_per100g: 156, protein_per100g: 12.6, carb_per100g: 2.1, fat_per100g: 10.5 },
    ])).toEqual({ kcal: 326, protein: 18, carb: 35.0, fat: 12.0 });
  });

  it.each([[5, "breakfast"], [10, "lunch"], [14, "lunch"], [15, "dinner"], [21, "snack"], [2, "snack"]])("%i 点 → %s", (h, t) => {
    expect(mealTypeAt(h)).toBe(t);
  });

  it("分钟格式化", () => {
    expect(formatMinutes(538)).toBe("8时58分");
    expect(formatMinutes(45)).toBe("45分");
  });
});

describe("克数草稿", () => {
  it("effectiveGrams：草稿是 1–3000 之间的数字时用草稿值，否则用已提交的克数", () => {
    expect(effectiveGrams({ grams: 150, gramDraft: "200" })).toBe(200);
    expect(effectiveGrams({ grams: 150, gramDraft: "" })).toBe(150);
    expect(effectiveGrams({ grams: 150, gramDraft: "abc" })).toBe(150);
    expect(effectiveGrams({ grams: 150, gramDraft: "0" })).toBe(150);
    expect(effectiveGrams({ grams: 150, gramDraft: "3001" })).toBe(150);
    expect(effectiveGrams({ grams: 150 })).toBe(150);
  });
  it("settleGrams：空或非数字恢复原值，越界截到 1–3000，正常值取整", () => {
    expect(settleGrams({ grams: 150, gramDraft: "" })).toBe(150);
    expect(settleGrams({ grams: 150, gramDraft: "x" })).toBe(150);
    expect(settleGrams({ grams: 150, gramDraft: "0" })).toBe(1);
    expect(settleGrams({ grams: 150, gramDraft: "3001" })).toBe(3000);
    expect(settleGrams({ grams: 150, gramDraft: "200.6" })).toBe(201);
    expect(settleGrams({ grams: 150 })).toBe(150);
  });
});
