import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addDishImage, createDish, listDishes } from "@/lib/server/repo/dishes";
import { imageDataUrl, saveImage } from "@/lib/server/storage";
import { aiEmbed } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Fields = z.object({
  name: z.string().trim().min(1).max(32),
  portionGrams: z.coerce.number().int().min(1).max(3000),
  kcalPer100g: z.coerce.number().min(0).max(900),
  proteinPer100g: z.coerce.number().min(0).max(100),
  carbPer100g: z.coerce.number().min(0).max(100),
  fatPer100g: z.coerce.number().min(0).max(100),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ dishes: await listDishes(me.userId, new URL(req.url).searchParams.get("q") ?? undefined) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const form = await req.formData();
    const p = Fields.safeParse(Object.fromEntries([...form.entries()].filter(([, v]) => typeof v === "string")));
    const photos = form.getAll("photos").filter((v): v is File => v instanceof Blob);
    if (!p.success || photos.length < 1 || photos.length > 3) throw new HttpError(400, "INVALID_INPUT");
    const id = await createDish(me.userId, { ...p.data, source: "photo" });
    for (const f of photos) {
      const path = await saveImage(me.userId, f);
      const vec = await aiEmbed(me.userId, [{ image: await imageDataUrl(me.userId, path) }]).then((v) => v[0] ?? null).catch(() => null);
      await addDishImage(me.userId, id, path, vec);
    }
    return json({ id }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
