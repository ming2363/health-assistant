import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { activityOfDay, activityOfDayFull, bodyOfDay, latestBody, mergeActivity, sleepOfDay, sleepSeries, upsertBody, upsertSleep } from "@/lib/server/repo/metrics";

describe("健康指标", () => {
  beforeEach(resetDb);

  it("身体成分同日覆盖，取最新", async () => {
    await upsertBody(7, "2026-11-27", "2026-11-27 08:00:00", { weightKg: 75.8, bodyFatPct: 24.5 }, null);
    await upsertBody(7, "2026-11-28", "2026-11-28 12:47:00", { weightKg: 75.6, bodyFatPct: 24.4, bmi: 26.2 }, "7/a.jpg");
    await upsertBody(7, "2026-11-28", "2026-11-28 12:47:00", { weightKg: 75.6, bodyFatPct: 24.3, bmi: 26.2 }, "7/b.jpg");
    expect(await latestBody(7)).toMatchObject({ date: "2026-11-28", data: { bodyFatPct: 24.3 } });
  });

  it("睡眠按日期区间查询", async () => {
    await upsertSleep(7, "2026-11-28", { totalMin: 538, score: 81, bedTime: "03:07" }, null);
    const s = await sleepSeries(7, "2026-11-22", "2026-11-28");
    expect(s).toEqual([{ date: "2026-11-28", totalMin: 538, score: 81, bedTime: "03:07" }]);
  });

  it("活动同日合并字段", async () => {
    await mergeActivity(7, "2026-11-28", { steps: 6842, activeKcal: 286 }, null);
    await mergeActivity(7, "2026-11-28", { restingHr: 61, avgSpo2: 95 }, null);
    expect(await activityOfDay(7, "2026-11-28")).toEqual({ steps: 6842, activeKcal: 286, restingHr: 61, avgSpo2: 95 });
  });

  it("当日详情查询带截图路径，缺日为 null", async () => {
    await upsertBody(7, "2026-11-28", "2026-11-28 08:00:00", { weightKg: 75.6 }, "7/scale.jpg");
    await upsertSleep(7, "2026-11-28", { totalMin: 480 }, "7/sleep.jpg");
    await mergeActivity(7, "2026-11-28", { steps: 8000 }, "7/steps.jpg");
    expect(await bodyOfDay(7, "2026-11-28")).toMatchObject({ date: "2026-11-28", imagePath: "7/scale.jpg", data: { weightKg: 75.6 } });
    expect(await sleepOfDay(7, "2026-11-28")).toMatchObject({ totalMin: 480, imagePath: "7/sleep.jpg" });
    expect(await activityOfDayFull(7, "2026-11-28")).toMatchObject({ steps: 8000, imagePath: "7/steps.jpg" });
    expect(await bodyOfDay(7, "2026-11-27")).toBeNull();
    expect(await sleepOfDay(7, "2026-11-27")).toBeNull();
    expect(await activityOfDayFull(7, "2026-11-27")).toBeNull();
  });
});
