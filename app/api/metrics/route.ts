import { requireUser } from "@/lib/server/auth";
import { activitySeries, latestBody, prevBody, sleepSeries } from "@/lib/server/repo/metrics";
import { weightSeries } from "@/lib/server/repo/weights";
import { getGoal } from "@/lib/server/repo/goal";
import { addDays, today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";

const DAYS: Record<string, number> = { week: 7, month: 30, year: 365 };

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const n = DAYS[new URL(req.url).searchParams.get("range") ?? "week"] ?? 7;
    const to = today();
    const from = today(addDays(new Date(), -(n - 1)));
    const body = await latestBody(me.userId);
    return json({
      range: { from, to },
      weights: await weightSeries(me.userId, from, to),
      goal: await getGoal(me.userId),
      body,
      bodyPrev: body ? await prevBody(me.userId, body.date) : null,
      sleeps: await sleepSeries(me.userId, from, to),
      activities: await activitySeries(me.userId, from, to),
    });
  } catch (e) {
    return errorResponse(e);
  }
}
