import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { searchFoods } from "@/lib/server/foods/search";
import { semanticSearchFoods } from "@/lib/server/foods/semantic";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Query = z.object({ q: z.string().trim().min(1).max(40), limit: z.coerce.number().int().min(1).max(50).optional() });

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Query.safeParse(Object.fromEntries(new URL(req.url).searchParams));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const foods = await searchFoods(p.data.q, { limit: p.data.limit });
    if (foods.length) return json({ foods });
    // 关键词搜不到时走向量语义兜底（如「士多啤梨」→草莓）；向量服务不可用不影响原结果
    return json({ foods: await semanticSearchFoods(me.userId, p.data.q, p.data.limit ?? 8).catch(() => []) });
  } catch (e) {
    return errorResponse(e);
  }
}
