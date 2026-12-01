import { database } from "../db";
import type { MealType } from "@/lib/calc/meal-type";
import type { Recipe } from "../recipes";

export async function getRecipes(userId: number, date: string, mealType: MealType): Promise<Recipe[] | null> {
  const [rows] = await database().query<any[]>("SELECT content FROM recipe_cache WHERE user_id = ? AND date = ? AND meal_type = ?", [userId, date, mealType]);
  return rows[0] ? (typeof rows[0].content === "string" ? JSON.parse(rows[0].content) : rows[0].content) : null;
}

export async function saveRecipes(userId: number, date: string, mealType: MealType, recipes: Recipe[]) {
  await database().query("INSERT INTO recipe_cache (user_id, date, meal_type, content) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), generated_at = CURRENT_TIMESTAMP", [userId, date, mealType, JSON.stringify(recipes)]);
}
