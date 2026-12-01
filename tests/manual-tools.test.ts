import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { addManual, addWorkout } from "@/lib/server/repo/manual";
import { runTool, TOOLS } from "@/lib/server/ask/tools";
import { buildSheets } from "@/lib/server/export";
import { today } from "@/lib/server/time";

describe("手动记录接入问答与导出", () => {
  beforeEach(resetDb);

  it("问答工具返回分类结果", async () => {
    await addManual(7, { type: "bp", measuredAt: `${today()} 08:10:00`, v1: 138, v2: 86, context: null });
    await addWorkout(7, { date: today(), kind: "快走", minutes: 40, kcal: 210 });
    expect(TOOLS.some((t) => t.function.name === "get_manual_metrics")).toBe(true);
    const r = await runTool(7, "get_manual_metrics", "{\"days\":7}");
    expect((r.result as any).bp[0]).toMatchObject({ v1: 138, v2: 86 });
    expect((r.result as any).workouts[0]).toMatchObject({ kind: "快走", kcal: 210 });
    expect(r.ref.href).toBe("/data#manual");
  });

  it("导出两张工作表", async () => {
    await addManual(7, { type: "glucose", measuredAt: "2026-11-28 07:30:00", v1: 5.3, v2: null, context: "空腹" });
    const sheets = await buildSheets(7, ["manual"], "2026-11-01", "2026-11-30");
    expect(sheets.map((s) => s.name)).toEqual(["血压血糖腰围", "手动运动"]);
    expect(sheets[0]!.rows[0]).toEqual(["2026-11-28 07:30", "血糖", "5.3 mmol/L", "空腹"]);
  });
});
