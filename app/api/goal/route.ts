import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { saveGoal } from "@/lib/server/repo/goal";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Body = z.object({
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startWeight: z.number().min(25).max(300),
  targetWeight: z.number().min(25).max(300),
  planDays: z.number().int().min(7).max(1000),
});

export async function PUT(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    await saveGoal(me.userId, p.data);
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
