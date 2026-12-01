import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { createSavedMeal, latestMealDateBefore, mealsBetween } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";
import { ItemsSchema } from "./schema";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.object({ date: Day, mealType: z.enum(["breakfast", "lunch", "dinner", "snack"]), items: ItemsSchema });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const sp = new URL(req.url).searchParams;
    const from = Day.safeParse(sp.get("date") ?? sp.get("from"));
    const to = Day.safeParse(sp.get("date") ?? sp.get("to"));
    if (!from.success || !to.success) throw new HttpError(400, "INVALID_INPUT");
    // 带 from 翻页时带上更早的最近一条记录日期，中间空窗期也能直接翻到有记录的那段
    if (sp.has("from") && !sp.has("date")) return json({ meals: await mealsBetween(me.userId, from.data, to.data), olderDate: await latestMealDateBefore(me.userId, from.data) });
    return json({ meals: await mealsBetween(me.userId, from.data, to.data) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ id: await createSavedMeal(me.userId, p.data) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
