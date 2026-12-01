import { requireUser } from "@/lib/server/auth";
import { addDishImage, getDish } from "@/lib/server/repo/dishes";
import { imageDataUrl, saveImage } from "@/lib/server/storage";
import { aiEmbed } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const dishId = Number((await params).id);
    if (!(await getDish(me.userId, dishId))) throw new HttpError(404, "NOT_FOUND");
    const photo = (await req.formData()).get("photo");
    if (!(photo instanceof Blob)) throw new HttpError(400, "INVALID_INPUT");
    const path = await saveImage(me.userId, photo);
    const vec = await aiEmbed(me.userId, [{ image: await imageDataUrl(me.userId, path) }]).then((v) => v[0] ?? null).catch(() => null);
    return json({ imageId: await addDishImage(me.userId, dishId, path, vec) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
