import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addManual, addWorkout, deleteManual, manualBetween, workoutKcalOfDay } from "@/lib/server/repo/manual";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { mergeActivity } from "@/lib/server/repo/metrics";
import { loadToday } from "@/lib/server/today";

describe("手动记录", () => {
  beforeEach(resetDb);

  it("血压、血糖、腰围按时间查询，只能删自己的", async () => {
    const id = await addManual(7, { type: "bp", measuredAt: "2026-11-28 08:10:00", v1: 126, v2: 82, context: null });
    await addManual(7, { type: "glucose", measuredAt: "2026-11-28 07:30:00", v1: 5.3, v2: null, context: "空腹" });
    expect((await manualBetween(7, "2026-11-28", "2026-11-28")).map((r) => r.type)).toEqual(["glucose", "bp"]);
    expect(await deleteManual(8, id)).toBe(false);
    expect(await deleteManual(7, id)).toBe(true);
  });

  it("手动运动消耗计入今日活动消耗", async () => {
    await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
    await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
    await upsertWeight(7, "2026-11-28", 75.6);
    await mergeActivity(7, "2026-11-28", { activeKcal: 286 }, null);
    await addWorkout(7, { date: "2026-11-28", kind: "快走", minutes: 40, kcal: 210 });
    expect(await workoutKcalOfDay(7, "2026-11-28")).toBe(210);
    expect((await loadToday(7, "2026-11-28")).burnKcal).toBe(496);
  });
});
