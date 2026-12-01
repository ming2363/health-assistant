import { requireUser } from "@/lib/server/auth";
import { computeWeekStats, generateWeekNotes } from "@/lib/server/weekly";
import { getWeekly, saveWeekly } from "@/lib/server/repo/weekly";
import { weekStart, weekDays } from "@/lib/calc/week";
import { addDays, today } from "@/lib/server/time";
import { errorResponse, json } from "@/lib/server/errors";
import { HttpError } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    const q = new URL(req.url).searchParams.get("week");
    const now = today();
    const start = weekStart(q && /^\d{4}-\d{2}-\d{2}$/.test(q) ? q : now);
    const isCurrentWeek = start === weekStart(now);
    const prevStart = weekStart(today(addDays(new Date(`${start}T12:00:00+08:00`), -7)));
    const prevStats = await computeWeekStats(me.userId, prevStart);
    const cached = await getWeekly(me.userId, start);
    if (cached && (!isCurrentWeek || cached.generatedOn === now)) return json({ ...cached, prevStats, isCurrentWeek, days: weekDays(start) });
    const stats = await computeWeekStats(me.userId, start);
    // 要点生成失败（额度用完或上游失败）时仍返回统计值，不写缓存，便于重试
    let notes: Awaited<ReturnType<typeof generateWeekNotes>> | null = null;
    let notesError: "QUOTA" | "FAILED" | null = null;
    try {
      notes = await generateWeekNotes(me.userId, stats, prevStats.recordedDays ? prevStats : null);
    } catch (e) {
      if (e instanceof HttpError && e.status === 429) notesError = "QUOTA";
      else if (e instanceof HttpError && e.status === 502) notesError = "FAILED";
      else throw e;
    }
    if (notes) await saveWeekly(me.userId, start, now, stats, notes);
    return json({ stats, prevStats, notes, notesError, generatedOn: now, isCurrentWeek, days: weekDays(start) });
  } catch (e) {
    return errorResponse(e);
  }
}
