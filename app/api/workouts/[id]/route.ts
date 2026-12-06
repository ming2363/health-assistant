import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { deleteWorkout, updateWorkout } from "@/lib/server/repo/manual";
import { WorkoutDetailSchema, WORKOUT_KINDS } from "@/lib/server/workout-detail";
import { errorResponse, HttpError } from "@/lib/server/errors";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const PutBody = z.object({
  date: Day, kind: z.enum(WORKOUT_KINDS),
  minutes: z.number().int().min(1).max(1440), kcal: z.number().int().min(0).max(10000),
  detail: WorkoutDetailSchema.nullable().optional(),
});

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    if (!(await deleteWorkout(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function PUT(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const p = PutBody.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    const ok = await updateWorkout(me.userId, Number((await params).id), { ...p.data, detail: p.data.detail ?? null });
    if (!ok) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
