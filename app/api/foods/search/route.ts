import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { searchFoods } from "@/lib/server/foods/search";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Query = z.object({ q: z.string().trim().min(1).max(40), limit: z.coerce.number().int().min(1).max(50).optional() });

export async function GET(req: Request) {
  try {
    await requireUser(req);
    const p = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ foods: await searchFoods(p.data.q, { limit: p.data.limit }) });
  } catch (e) {
    return errorResponse(e);
  }
}
