import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { upsertWeight } from "@/lib/server/repo/weights";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({ date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), kg: z.number().min(25).max(300) });

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    await upsertWeight(me.userId, p.data.date, Math.round(p.data.kg * 10) / 10, "manual");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
