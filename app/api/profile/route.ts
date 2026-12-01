import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { getProfile, saveProfile } from "@/lib/server/repo/profile";
import { getGoal } from "@/lib/server/repo/goal";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({
  sex: z.enum(["male", "female"]),
  birthday: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  heightCm: z.number().min(100).max(230),
  activity: z.union([z.literal(1.2), z.literal(1.375), z.literal(1.55), z.literal(1.725)]),
  kcalOverride: z.number().int().min(800).max(5000).nullable(),
  waterOverride: z.number().int().min(500).max(6000).nullable(),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ profile: await getProfile(me.userId), goal: await getGoal(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    await saveProfile(me.userId, p.data);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
