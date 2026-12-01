import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { deleteDish, getDish, updateDish } from "@/lib/server/repo/dishes";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Patch = z.object({
  name: z.string().trim().min(1).max(32).optional(), portionGrams: z.number().int().min(1).max(3000).optional(),
  kcalPer100g: z.number().min(0).max(900).optional(), proteinPer100g: z.number().min(0).max(100).optional(),
  carbPer100g: z.number().min(0).max(100).optional(), fatPer100g: z.number().min(0).max(100).optional(),
});
type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const p = Patch.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    if (!(await getDish(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    await updateDish(me.userId, id, p.data);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    await deleteDish(me.userId, Number((await params).id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
