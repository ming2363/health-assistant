import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { weekDays, weekStart } from "@/lib/calc/week";
import { computeWeekStats } from "@/lib/server/weekly";
import { upsertWeight } from "@/lib/server/repo/weights";
import { upsertSleep, mergeActivity } from "@/lib/server/repo/metrics";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { GET } from "@/app/api/weekly/route";

const item = (kcal: number) => ({ name: "饭", grams: 100, kcalPer100g: kcal, proteinPer100g: 0, carbPer100g: 0, fatPer100g: 0, source: "manual" as const, dishId: null, edited: false, pickedFromLibrary: false, fromRecipe: true });

describe("自然周", () => {
  it("周一为一周开始", () => {
    expect(weekStart("2026-11-28")).toBe("2026-11-23");
    expect(weekStart("2026-11-23")).toBe("2026-11-23");
    expect(weekDays("2026-11-23")).toEqual(["2026-11-23", "2026-11-24", "2026-11-25", "2026-11-26", "2026-11-27", "2026-11-28", "2026-11-29"]);
  });
});

describe("周报", () => {
  let f: Awaited<ReturnType<typeof startFakeToolbox>>;
  beforeEach(async () => {
    await resetDb();
    f = await startFakeToolbox({ users: { t: { userId: 7, username: "zm", nickname: "张明", role: "user" } }, chat: () => ({ content: JSON.stringify({ items: [{ title: "减重节奏刚好", detail: "一周降 0.5 公斤。" }, { title: "睡得越来越晚", detail: "平均 02:32 入睡。" }, { title: "下周先做一件事", detail: "1 点前放下手机。" }] }) }) });
  });
  afterEach(() => f.close());

  it("程序计算统计值", async () => {
    await upsertWeight(7, "2026-11-23", 76.1);
    await upsertWeight(7, "2026-11-28", 75.6);
    await createSavedMeal(7, { date: "2026-11-23", mealType: "lunch", items: [item(1800)] });
    await createSavedMeal(7, { date: "2026-11-24", mealType: "lunch", items: [item(1600)] });
    await upsertSleep(7, "2026-11-23", { totalMin: 420, bedTime: "02:00" }, null);
    await upsertSleep(7, "2026-11-24", { totalMin: 480, bedTime: "03:00" }, null);
    await mergeActivity(7, "2026-11-23", { steps: 6000 }, null);
    const s = await computeWeekStats(7, "2026-11-23");
    expect(s).toMatchObject({ start: "2026-11-23", end: "2026-11-29", recordedDays: 2, avgKcal: 1700, weightStart: 76.1, weightEnd: 75.6, weightChange: -0.5, avgSleepMin: 450, avgBedTime: "02:30", avgSteps: 6000 });
    expect(s.daily).toHaveLength(7);
  });

  it("过去的周只生成一次", async () => {
    const req = () => new Request("http://x/api/weekly?week=2026-11-16", { headers: { cookie: "tb_session=t" } });
    const b = await (await GET(req())).json();
    expect(b.notes).toHaveLength(3);
    expect(b.isCurrentWeek).toBe(false);
    await GET(req());
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(1);
  });

  it("额度用完或生成失败时仍返回统计，并带 notesError", async () => {
    await upsertWeight(7, "2026-11-23", 76.1);
    await upsertWeight(7, "2026-11-28", 75.6);
    for (const [status, code, notesError] of [[429, "GLOBAL_BUDGET_EXCEEDED", "QUOTA"], [502, "UPSTREAM_FAILED", "FAILED"]] as const) {
      await f.close();
      f = await startFakeToolbox({ users: { t: { userId: 7, username: "zm", nickname: "张明", role: "user" } }, chat: () => ({ status, code }) });
      const req = () => new Request("http://x/api/weekly?week=2026-11-16", { headers: { cookie: "tb_session=t" } });
      const res = await GET(req());
      expect(res.status).toBe(200);
      const b = await res.json();
      expect(b.notes).toBeNull();
      expect(b.notesError).toBe(notesError);
      expect(b.stats.start).toBe("2026-11-16");
      expect(b.days).toHaveLength(7);
    }
  });
});
