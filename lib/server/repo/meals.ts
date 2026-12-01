import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import type { MealType } from "@/lib/calc/meal-type";
import { addDishImage, getDish, incrementUse, upsertAutoDish } from "./dishes";
import { itemTotals, scale } from "@/lib/calc/nutrition";

export async function createMealDraft(userId: number, d: { date: string; mealType: MealType; photoPath: string | null; morePhotos?: string[] | null; text: string | null }): Promise<number> {
  const [r] = await database().query<ResultSetHeader>(
    "INSERT INTO meals (user_id, date, meal_type, photo_path, more_photos, input_text, status) VALUES (?, ?, ?, ?, ?, ?, 'recognizing')",
    [userId, d.date, d.mealType, d.photoPath, d.morePhotos?.length ? JSON.stringify(d.morePhotos) : null, d.text],
  );
  return r.insertId;
}

// log：识别过程（观察文字、清单、匹配条目、模型、各阶段用时），供刷新页面后恢复显示
export async function markMeal(userId: number, mealId: number, status: "recognizing" | "pending_confirm" | "failed", failReason: string | null = null, embedding: number[] | null = null, log: unknown = undefined) {
  await database().query(
    `UPDATE meals SET status = ?, fail_reason = ?, photo_embedding = COALESCE(?, photo_embedding)${log === undefined ? "" : ", recognize_log = ?"} WHERE id = ? AND user_id = ?`,
    [status, failReason, embedding ? JSON.stringify(embedding) : null, ...(log === undefined ? [] : [typeof log === "string" ? log : JSON.stringify(log)]), mealId, userId],
  );
}

const parseJson = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as any;

export async function getMeal(userId: number, mealId: number) {
  const [rows] = await database().query<any[]>("SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, meal_type, photo_path, more_photos, photo_embedding, input_text, status, fail_reason, recognize_log FROM meals WHERE id = ? AND user_id = ?", [mealId, userId]);
  const r = rows[0];
  if (!r) return null;
  const morePhotos: string[] = r.more_photos ? parseJson(r.more_photos) : [];
  return { id: r.id as number, date: r.date as string, mealType: r.meal_type as MealType, photoPath: r.photo_path as string | null, morePhotos, text: r.input_text as string | null, status: r.status as string,
    failReason: r.fail_reason as string | null, recognizeLog: r.recognize_log ? parseJson(r.recognize_log) : null,
    embedding: r.photo_embedding ? (parseJson(r.photo_embedding) as number[]) : null };
}

export type ConfirmItem = { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number; source: "ai" | "dish" | "manual" | "food"; dishId: number | null; foodId?: string | null; basis?: string | null; gramsBasis?: string | null; edited: boolean; pickedFromLibrary: boolean; fromRecipe?: boolean };

async function writeItems(userId: number, mealId: number, items: ConfirmItem[]) {
  await database().query("DELETE FROM meal_items WHERE meal_id = ?", [mealId]);
  for (const i of items) {
    let dishId = i.dishId;
    // 食谱方案的食材不沉淀为我的菜品
    if (!dishId && !i.fromRecipe && (i.edited || i.source === "manual")) {
      dishId = await upsertAutoDish(userId, { name: i.name, grams: i.grams, kcalPer100g: i.kcalPer100g, proteinPer100g: i.proteinPer100g, carbPer100g: i.carbPer100g, fatPer100g: i.fatPer100g });
    }
    await database().query(
      "INSERT INTO meal_items (meal_id, name, grams, kcal_per100g, protein_per100g, carb_per100g, fat_per100g, source, dish_id, food_id, basis, grams_basis, edited) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
      [mealId, i.name, i.grams, i.kcalPer100g, i.proteinPer100g, i.carbPer100g, i.fatPer100g, i.source, dishId, i.foodId ?? null, i.edited ? "manual" : (i.basis ?? null), i.gramsBasis ?? null, i.edited ? 1 : 0],
    );
  }
  await incrementUse(userId, items.map((i) => i.dishId).filter((x): x is number => x != null));
}

export async function confirmMeal(userId: number, mealId: number, items: ConfirmItem[], when?: { date: string; mealType: MealType }) {
  const meal = await getMeal(userId, mealId);
  if (!meal) throw new Error("NOT_FOUND");
  await writeItems(userId, mealId, items);
  // 识别后用户可能改了餐次或日期，按确认时的值保存
  await database().query(
    "UPDATE meals SET status = 'saved', fail_reason = NULL, date = COALESCE(?, date), meal_type = COALESCE(?, meal_type) WHERE id = ? AND user_id = ?",
    [when?.date ?? null, when?.mealType ?? null, mealId, userId],
  );
  // 用户从库里选中的菜品：把这张照片追加为参考图，越用越准
  if (meal.photoPath) {
    for (const i of items) {
      if (i.pickedFromLibrary && i.dishId && (await getDish(userId, i.dishId))) await addDishImage(userId, i.dishId, meal.photoPath, meal.embedding);
    }
  }
}

export async function createSavedMeal(userId: number, d: { date: string; mealType: MealType; items: ConfirmItem[] }): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO meals (user_id, date, meal_type, status) VALUES (?, ?, ?, 'saved')", [userId, d.date, d.mealType]);
  await writeItems(userId, r.insertId, d.items);
  return r.insertId;
}

export type MealView = {
  id: number; date: string; mealType: MealType; time: string; photoPath: string | null;
  items: Array<{ name: string; grams: number; kcal: number; protein: number; carb: number; fat: number; source: string }>;
  totals: { kcal: number; protein: number; carb: number; fat: number };
};

export async function mealsBetween(userId: number, from: string, to: string): Promise<MealView[]> {
  const [meals] = await database().query<any[]>(
    "SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, meal_type, DATE_FORMAT(created_at, '%H:%i') AS time, photo_path FROM meals WHERE user_id = ? AND status = 'saved' AND date BETWEEN ? AND ? ORDER BY date, FIELD(meal_type,'breakfast','lunch','dinner','snack'), id",
    [userId, from, to],
  );
  if (!meals.length) return [];
  const [items] = await database().query<any[]>("SELECT * FROM meal_items WHERE meal_id IN (?) ORDER BY id", [meals.map((m) => m.id)]);
  return meals.map((m) => {
    const its = items.filter((i) => i.meal_id === m.id).map((i) => ({ ...i, kcal_per100g: Number(i.kcal_per100g), protein_per100g: Number(i.protein_per100g), carb_per100g: Number(i.carb_per100g), fat_per100g: Number(i.fat_per100g) }));
    return {
      id: m.id, date: m.date, mealType: m.meal_type, time: m.time, photoPath: m.photo_path,
      items: its.map((i) => ({ name: i.name, grams: i.grams, kcal: Math.round(scale(i.kcal_per100g, i.grams)), protein: scale(i.protein_per100g, i.grams), carb: scale(i.carb_per100g, i.grams), fat: scale(i.fat_per100g, i.grams), source: i.source })),
      totals: itemTotals(its),
    };
  });
}

// 早于 from 的最近一条已保存记录的日期，没有则 null（「更早的记录」按钮直接跳到这里）
export async function latestMealDateBefore(userId: number, from: string): Promise<string | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(MAX(date), '%Y-%m-%d') AS d FROM meals WHERE user_id = ? AND status = 'saved' AND date < ?", [userId, from]);
  return rows[0]?.d ?? null;
}

export function mealsOfDay(userId: number, date: string) {
  return mealsBetween(userId, date, date);
}

export async function deleteMeal(userId: number, id: number) {
  const [r] = await database().query<ResultSetHeader>("DELETE FROM meals WHERE id = ? AND user_id = ?", [id, userId]);
  if (r.affectedRows) await database().query("DELETE FROM meal_items WHERE meal_id = ?", [id]);
}

// 「已记录 N 天」：有餐食记录的去重天数
export async function recordedDays(userId: number): Promise<number> {
  const [rows] = await database().query<any[]>("SELECT COUNT(DISTINCT date) AS n FROM meals WHERE user_id = ? AND status = 'saved'", [userId]);
  return Number(rows[0].n);
}
