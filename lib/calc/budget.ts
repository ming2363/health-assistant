export type Sex = "male" | "female";
export const ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725 } as const;
export const ACTIVITY_LABEL: Record<number, string> = { 1.2: "久坐", 1.375: "轻度活动", 1.55: "中度活动", 1.725: "高强度活动" };

export type Budget = { age: number; bmr: number; tdee: number; weeklyLossKg: number; deficit: number; kcal: number; kcalAuto: number; proteinG: number; fatG: number; carbG: number; waterMl: number; waterAuto: number };

export function ageOn(birthday: string, date: string): number {
  const [by, bm, bd] = birthday.split("-").map(Number) as [number, number, number];
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return y - by - (m < bm || (m === bm && d < bd) ? 1 : 0);
}

export function bmr(sex: Sex, w: number, h: number, age: number): number {
  const v = 10 * w + 6.25 * h - 5 * age + (sex === "male" ? 5 : -161);
  return Math.round(v * 100) / 100;
}

// 每周减重按剩余天数动态计算：体重变化后预算自动调整
export function planBudget(i: {
  sex: Sex; birthday: string; heightCm: number; activity: number; currentWeight: number; targetWeight: number;
  remainingDays: number; date: string; kcalOverride?: number | null; waterOverride?: number | null;
}): Budget {
  const age = ageOn(i.birthday, i.date);
  const b = bmr(i.sex, i.currentWeight, i.heightCm, age);
  const tdee = Math.round(b * i.activity);
  const toLose = Math.max(0, i.currentWeight - i.targetWeight);
  const weekly = toLose > 0 ? Math.round((toLose / Math.max(1, i.remainingDays)) * 7 * 100) / 100 : 0;
  const deficit = Math.round((weekly * 7700) / 7);
  const floor = i.sex === "male" ? 1500 : 1200;
  const kcalAuto = Math.max(tdee - deficit, floor);
  const kcal = i.kcalOverride ?? kcalAuto;
  const proteinG = Math.round(1.2 * i.currentWeight);
  const fat = (kcal * 0.25) / 9;
  const carbG = Math.max(0, Math.round((kcal - proteinG * 4 - fat * 9) / 4));
  const waterAuto = Math.round((i.currentWeight * 30) / 50) * 50;
  return { age, bmr: b, tdee, weeklyLossKg: weekly, deficit, kcal, kcalAuto, proteinG, fatG: Math.round(fat), carbG, waterMl: i.waterOverride ?? waterAuto, waterAuto };
}
