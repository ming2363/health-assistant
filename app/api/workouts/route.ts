import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { addWorkout, workoutsBetween } from "@/lib/server/repo/manual";
import { WorkoutDetailSchema, WORKOUT_KINDS } from "@/lib/server/workout-detail";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Body = z.object({
  date: Day, kind: z.enum(WORKOUT_KINDS),
  minutes: z.number().int().min(0).max(1440), kcal: z.number().int().min(0).max(10000),
  detail: WorkoutDetailSchema.nullable().optional(),
});

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const sp = new URL(req.url).searchParams;
    const from = Day.safeParse(sp.get("from")), to = Day.safeParse(sp.get("to"));
    if (!from.success || !to.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ rows: await workoutsBetween(me.userId, from.data, to.data) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    return json({ id: await addWorkout(me.userId, { ...p.data, detail: p.data.detail ?? null }) }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
