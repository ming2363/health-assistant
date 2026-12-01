import { requireUser } from "@/lib/server/auth";
import { deleteMeal, getMeal } from "@/lib/server/repo/meals";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const meal = await getMeal(me.userId, Number((await params).id));
    if (!meal) throw new HttpError(404, "NOT_FOUND");
    return json({ meal: { ...meal, photos: [meal.photoPath, ...meal.morePhotos].filter((p): p is string => !!p) } });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    await deleteMeal(me.userId, Number((await params).id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
