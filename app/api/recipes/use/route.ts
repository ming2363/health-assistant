import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { getRecipes } from "@/lib/server/repo/recipes";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]), recipeId: z.string().regex(/^r[1-3]$/) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const r = (await getRecipes(me.userId, p.data.date, p.data.mealType))?.find((x) => x.id === p.data.recipeId);
    if (!r) throw new HttpError(404, "NOT_FOUND");
    const mealId = await createSavedMeal(me.userId, { date: p.data.date, mealType: p.data.mealType, items: r.items.map((i) => ({ ...i, source: "manual" as const, dishId: null, edited: false, pickedFromLibrary: false, fromRecipe: true })) });
    return json({ mealId }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
