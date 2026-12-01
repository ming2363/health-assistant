import { z } from "zod";
import { aiChat } from "./toolbox";
import { HttpError } from "./errors";
import { loadToday } from "./today";
import { listDishes } from "./repo/dishes";
import { mealsBetween } from "./repo/meals";
import { addDays, today as todayStr } from "./time";
import { MEAL_TYPES, MEAL_LABEL, type MealType } from "@/lib/calc/meal-type";

const Item = z.object({ name: z.string().min(1).max(32), grams: z.number().int().min(1).max(2000), kcalPer100g: z.number().min(0).max(900), proteinPer100g: z.number().min(0).max(100), carbPer100g: z.number().min(0).max(100), fatPer100g: z.number().min(0).max(100) });
const RecipeOut = z.object({
  name: z.string().min(1).max(40), kcal: z.number().int().min(50).max(2000), proteinG: z.number().min(0), carbG: z.number().min(0), fatG: z.number().min(0),
  note: z.string().max(40), ingredients: z.string().min(1).max(200), steps: z.array(z.string().min(1).max(80)).min(1).max(8), items: z.array(Item).min(1).max(6),
}).refine((r) => { const k = r.items.reduce((s, i) => s + (i.kcalPer100g * i.grams) / 100, 0); return Math.abs(k - r.kcal) <= r.kcal * 0.15; }, "热量与食材合计不一致");
const Out = z.object({ recipes: z.array(RecipeOut).min(2).max(3) });

export type Recipe = z.infer<typeof RecipeOut> & { id: string };

// 下一个推荐餐次：只推荐正餐（早餐 10 点、午餐 14 点、晚餐 20 点截止），从第一个截止时间还没过的正餐起，取今天还没记的；都过了或都记了就推荐明天早餐
const MAIN_MEALS: Array<{ type: MealType; until: number }> = [{ type: "breakfast", until: 10 }, { type: "lunch", until: 14 }, { type: "dinner", until: 20 }];
export function nextMealType(hour: number, recorded: Set<MealType>): { mealType: MealType; tomorrow: boolean } {
  const next = MAIN_MEALS.find((m) => m.until > hour && !recorded.has(m.type));
  return next ? { mealType: next.type, tomorrow: false } : { mealType: "breakfast", tomorrow: true };
}

export async function generateRecipes(userId: number, date: string, mealType: MealType): Promise<Recipe[]> {
  const t = await loadToday(userId, date);
  const favorites = (await listDishes(userId)).slice(0, 15).map((d) => d.name);
  const recent = [...new Set((await mealsBetween(userId, todayStr(addDays(new Date(`${date}T12:00:00+08:00`), -6)), date)).flatMap((m) => m.items.map((i) => i.name)))];
  const gap = t.budget ? { leftKcal: t.leftKcal, proteinG: Math.max(0, t.budget.proteinG - t.eaten.protein), carbG: Math.max(0, t.budget.carbG - t.eaten.carb), fatG: Math.max(0, t.budget.fatG - t.eaten.fat) } : null;
  const out = await aiChat(userId, {
    purpose: "text", responseFormat: "json", maxTokens: 1800,
    messages: [
      { role: "system", content: `你是家常菜营养师。为「${MEAL_LABEL[mealType]}」推荐 2–3 个方案，家里能做、食材好买。优先用用户常吃的菜，避免和最近 7 天重复太多；热量不超过剩余热量，优先补营养缺口。每个方案给：name、kcal（整数）、proteinG、carbG、fatG、note（一句话理由，不超过 20 字）、ingredients（用料）、steps（2–6 步做法）、items（组成食物：name、grams、每 100 克 kcalPer100g/proteinPer100g/carbPer100g/fatPer100g，合计热量要与 kcal 一致）。只输出 JSON：{"recipes":[...]}` },
      { role: "user", content: JSON.stringify({ gap, favorites, recent }) },
    ],
  });
  try {
    return Out.parse(JSON.parse(out.content)).recipes.map((r, i) => ({ ...r, id: `r${i + 1}` }));
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}
