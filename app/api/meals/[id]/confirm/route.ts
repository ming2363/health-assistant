import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { MEAL_TYPES, type MealType } from "@/lib/calc/meal-type";
import { confirmMeal, getMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError } from "@/lib/server/errors";
import { ItemsSchema } from "../../schema";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
    const p = z.object({ items: ItemsSchema, date: Day.optional(), mealType: z.enum(MEAL_TYPES as [MealType, ...MealType[]]).optional() }).safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (!(await getMeal(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    await confirmMeal(me.userId, id, p.data.items, p.data.date && p.data.mealType ? { date: p.data.date, mealType: p.data.mealType } : undefined);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
