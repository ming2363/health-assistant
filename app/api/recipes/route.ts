import { requireUser } from "@/lib/server/auth";
import { generateRecipes, nextMealType } from "@/lib/server/recipes";
import { getRecipes, saveRecipes } from "@/lib/server/repo/recipes";
import { mealsOfDay } from "@/lib/server/repo/meals";
import { addDays, today } from "@/lib/server/time";
import { MEAL_TYPES, type MealType } from "@/lib/calc/meal-type";
import { errorResponse, json } from "@/lib/server/errors";

async function target(req: Request, userId: number) {
  // zh-CN 会输出「6时」导致 NaN，用 en-US + h23 拿到纯数字小时
  const hour = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Shanghai", hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const q = new URL(req.url).searchParams.get("meal") as MealType | null;
  const recorded = new Set((await mealsOfDay(userId, today())).map((m) => m.mealType));
  const pick = nextMealType(hour, recorded);
  const mealType = q && MEAL_TYPES.includes(q) ? q : pick.mealType;
  // 当天正餐都记完（或已是晚上）时推荐的是明天早餐
  const date = !q && pick.tomorrow ? today(addDays(new Date(), 1)) : today();
  return { mealType, date };
}

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const { mealType, date } = await target(req, me.userId);
    let recipes = await getRecipes(me.userId, date, mealType);
    if (!recipes) { recipes = await generateRecipes(me.userId, today(), mealType); await saveRecipes(me.userId, date, mealType, recipes); }
    return json({ mealType, date, recipes });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const { mealType, date } = await target(req, me.userId);
    const recipes = await generateRecipes(me.userId, today(), mealType);
    await saveRecipes(me.userId, date, mealType, recipes);
    return json({ mealType, date, recipes });
  } catch (e) {
    return errorResponse(e);
  }
}
