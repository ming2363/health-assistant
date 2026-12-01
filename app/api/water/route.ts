import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addWater } from "@/lib/server/repo/water";
import { today } from "@/lib/server/time";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Body = z.object({ ml: z.number().int().min(10).max(2000) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ id: await addWater(me.userId, today(), p.data.ml) });
  } catch (e) {
    return errorResponse(e);
  }
}
