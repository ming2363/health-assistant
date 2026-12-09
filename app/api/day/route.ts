import { requireUser } from "@/lib/server/auth";
import { activitySeries, bodyOfDay, prevBody, sleepOfDay, sleepSeries, activityOfDayFull } from "@/lib/server/repo/metrics";
import { weightSeries } from "@/lib/server/repo/weights";
import { manualBetween, workoutsBetween } from "@/lib/server/repo/manual";
import { addDays } from "@/lib/server/time";
import { HttpError, errorResponse, json } from "@/lib/server/errors";

const ISO = /^\d{4}-\d{2}-\d{2}$/;
const prevDate = (date: string) => addDays(new Date(`${date}T00:00:00`), -1);
const fmt = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// 当日详情：四类指标 + 手动记录 + 运动，各带「上一条」用于涨跌对比
export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const date = new URL(req.url).searchParams.get("date") ?? "";
    if (!ISO.test(date)) throw new HttpError(400, "BAD_DATE");
    const before = fmt(prevDate(date));
    const [weights, prevWeights, body, bodyPrev, sleep, prevSleeps, activity, prevActs, manual, workouts] = await Promise.all([
      weightSeries(me.userId, date, date),
      weightSeries(me.userId, "2000-01-01", before),
      bodyOfDay(me.userId, date),
      prevBody(me.userId, date),
      sleepOfDay(me.userId, date),
      sleepSeries(me.userId, "2000-01-01", before),
      activityOfDayFull(me.userId, date),
      activitySeries(me.userId, "2000-01-01", before),
      manualBetween(me.userId, date, date),
      workoutsBetween(me.userId, date, date),
    ]);
    return json({
      date,
      weight: weights[0] ?? null,
      weightPrev: prevWeights.at(-1) ?? null,
      body, bodyPrev,
      sleep, sleepPrev: prevSleeps.at(-1) ?? null,
      activity, activityPrev: prevActs.at(-1) ?? null,
      manual, workouts,
    });
  } catch (e) {
    return errorResponse(e);
  }
}
