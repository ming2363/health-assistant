import type { ResultSetHeader } from "mysql2";
import { database } from "../db";

export const MATCH_MIN_SCORE = 0.75;
export const MATCH_TOP_K = 3;
export const MAX_DISH_IMAGES = 10;

export type Dish = {
  id: number; name: string; portionGrams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number;
  source: "photo" | "auto"; useCount: number; images: Array<{ id: number; path: string }>;
};
type NewDish = Omit<Dish, "id" | "useCount" | "images">;

const toDish = (r: any, images: Array<{ id: number; path: string }>): Dish => ({
  id: r.id, name: r.name, portionGrams: r.portion_grams, kcalPer100g: Number(r.kcal_per100g), proteinPer100g: Number(r.protein_per100g),
  carbPer100g: Number(r.carb_per100g), fatPer100g: Number(r.fat_per100g), source: r.source, useCount: r.use_count, images,
});

async function imagesOf(userId: number, ids: number[]) {
  if (!ids.length) return new Map<number, Array<{ id: number; path: string }>>();
  const [rows] = await database().query<any[]>("SELECT id, dish_id, image_path FROM dish_images WHERE user_id = ? AND dish_id IN (?) ORDER BY id", [userId, ids]);
  const m = new Map<number, Array<{ id: number; path: string }>>();
  for (const r of rows) m.set(r.dish_id, [...(m.get(r.dish_id) ?? []), { id: r.id, path: r.image_path }]);
  return m;
}

export async function listDishes(userId: number, q?: string): Promise<Dish[]> {
  const [rows] = await database().query<any[]>("SELECT * FROM dishes WHERE user_id = ? AND name LIKE ? ORDER BY use_count DESC, id DESC", [userId, `%${q ?? ""}%`]);
  const imgs = await imagesOf(userId, rows.map((r) => r.id));
  return rows.map((r) => toDish(r, imgs.get(r.id) ?? []));
}

export async function getDish(userId: number, id: number): Promise<Dish | null> {
  const [rows] = await database().query<any[]>("SELECT * FROM dishes WHERE user_id = ? AND id = ?", [userId, id]);
  if (!rows[0]) return null;
  return toDish(rows[0], (await imagesOf(userId, [id])).get(id) ?? []);
}

export async function createDish(userId: number, d: NewDish): Promise<number> {
  const [r] = await database().query<ResultSetHeader>(
    "INSERT INTO dishes (user_id, name, portion_grams, kcal_per100g, protein_per100g, carb_per100g, fat_per100g, source) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
    [userId, d.name, d.portionGrams, d.kcalPer100g, d.proteinPer100g, d.carbPer100g, d.fatPer100g, d.source],
  );
  return r.insertId;
}

export async function updateDish(userId: number, id: number, p: Partial<Omit<NewDish, "source">>) {
  const map: Record<string, string> = { name: "name", portionGrams: "portion_grams", kcalPer100g: "kcal_per100g", proteinPer100g: "protein_per100g", carbPer100g: "carb_per100g", fatPer100g: "fat_per100g" };
  const sets: string[] = [];
  const vals: unknown[] = [];
  for (const [k, col] of Object.entries(map)) {
    const v = (p as Record<string, unknown>)[k];
    if (v !== undefined) { sets.push(`${col} = ?`); vals.push(v); }
  }
  if (sets.length) await database().query(`UPDATE dishes SET ${sets.join(", ")} WHERE id = ? AND user_id = ?`, [...vals, id, userId]);
}

export async function deleteDish(userId: number, id: number) {
  await database().query("DELETE FROM dish_images WHERE dish_id = ? AND user_id = ?", [id, userId]);
  await database().query("DELETE FROM dishes WHERE id = ? AND user_id = ?", [id, userId]);
}

export async function upsertAutoDish(userId: number, i: { name: string; grams: number; kcalPer100g: number; proteinPer100g: number; carbPer100g: number; fatPer100g: number }): Promise<number> {
  const [r] = await database().query<ResultSetHeader>(
    `INSERT INTO dishes (user_id, name, portion_grams, kcal_per100g, protein_per100g, carb_per100g, fat_per100g, source) VALUES (?, ?, ?, ?, ?, ?, ?, 'auto')
     ON DUPLICATE KEY UPDATE id = LAST_INSERT_ID(id), portion_grams = VALUES(portion_grams), kcal_per100g = VALUES(kcal_per100g),
       protein_per100g = VALUES(protein_per100g), carb_per100g = VALUES(carb_per100g), fat_per100g = VALUES(fat_per100g)`,
    [userId, i.name, i.grams, i.kcalPer100g, i.proteinPer100g, i.carbPer100g, i.fatPer100g],
  );
  return r.insertId;
}

export async function incrementUse(userId: number, dishIds: number[]) {
  if (dishIds.length) await database().query("UPDATE dishes SET use_count = use_count + 1 WHERE user_id = ? AND id IN (?)", [userId, dishIds]);
}

export async function addDishImage(userId: number, dishId: number, path: string, embedding: number[] | null): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO dish_images (dish_id, user_id, image_path, embedding) VALUES (?, ?, ?, ?)", [dishId, userId, path, embedding ? JSON.stringify(embedding) : null]);
  const [rows] = await database().query<any[]>("SELECT id FROM dish_images WHERE dish_id = ? AND user_id = ? ORDER BY id DESC LIMIT 100 OFFSET ?", [dishId, userId, MAX_DISH_IMAGES]);
  if (rows.length) await database().query("DELETE FROM dish_images WHERE id IN (?)", [rows.map((x) => x.id)]);
  return r.insertId;
}

export async function deleteDishImage(userId: number, imageId: number) {
  await database().query("DELETE FROM dish_images WHERE id = ? AND user_id = ?", [imageId, userId]);
}

export async function embeddingPool(userId: number) {
  const [rows] = await database().query<any[]>("SELECT dish_id, embedding FROM dish_images WHERE user_id = ? AND embedding IS NOT NULL", [userId]);
  return rows.map((r) => ({ dishId: r.dish_id as number, vector: (typeof r.embedding === "string" ? JSON.parse(r.embedding) : r.embedding) as number[] }));
}
