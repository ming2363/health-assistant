import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addWorkout, updateWorkout, workoutsBetween } from "@/lib/server/repo/manual";
import { ImportResult, normalizeRawImport } from "@/lib/server/import/health-image";
import { WorkoutDetailSchema } from "@/lib/server/workout-detail";

const detail = {
  name: "室内跑步", time: "15:44", seconds: 3605, main: { v: "5.29", u: "公里" },
  hr: { avg: 138, max: 173 }, zones: [559, 714, 1542, 766, 11],
  pace: { avg: 682, best: 346, per: "公里" }, splits: [625, 486, 474, 592, 677],
  series: { hr: [120, 138, 150, 173, 160], pace: [700, 680, 660, 640, 682] },
};

describe("运动详情存取", () => {
  beforeEach(resetDb);

  it("详情与逐点曲线完整往返，更新可改详情", async () => {
    const id = await addWorkout(7, { date: "2026-12-03", kind: "跑步", minutes: 60, kcal: 402, detail });
    const got = (await workoutsBetween(7, "2026-12-03", "2026-12-03"))[0]!;
    expect(got.detail).toEqual(detail);
    expect(await updateWorkout(7, id, { date: "2026-12-03", kind: "跑步", minutes: 61, kcal: 410, detail: null })).toBe(true);
    expect((await workoutsBetween(7, "2026-12-03", "2026-12-03"))[0]!.detail).toBeNull();
    expect(await updateWorkout(8, id, { date: "2026-12-03", kind: "跑步", minutes: 1, kcal: 1 })).toBe(false);
  });

  it("旧记录无详情返回 null", async () => {
    await addWorkout(7, { date: "2026-12-01", kind: "快走", minutes: 40, kcal: 206 });
    expect((await workoutsBetween(7, "2026-12-01", "2026-12-01"))[0]!.detail).toBeNull();
  });
});

describe("运动截图提取规范化", () => {
  it("归一类型与日期、去空值、取整后可通过校验", () => {
    const raw = { type: "workout", date: "12月3日", kind: "室内跑步", minutes: "60.4", kcal: "402.2", detail: { name: "室内跑步", hr: { avg: 138, max: 173 }, load: null, series: { hr: [120, 138, 150] } } };
    const norm = normalizeRawImport(raw, "2026-12-06") as any;
    expect(norm.date).toBe("2026-12-03");
    expect(norm.kind).toBe("跑步");
    expect(norm.minutes).toBe(60);
    expect(norm.kcal).toBe(402);
    expect(norm.detail.load).toBeUndefined();
    expect(norm.detail.series.hr).toEqual([120, 138, 150]);
    const parsed = ImportResult.parse(norm);
    expect(parsed.type).toBe("workout");
  });

  it("详情指标越界被拒绝", () => {
    expect(WorkoutDetailSchema.safeParse({ hr: { avg: 300, max: 173 } }).success).toBe(false);
    expect(WorkoutDetailSchema.safeParse({ zones: [1, 2, 3, 4, 5, 6] }).success).toBe(false);
  });
});
