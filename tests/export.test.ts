import ExcelJS from "exceljs";
import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { upsertWeight } from "@/lib/server/repo/weights";
import { upsertBody, upsertSleep } from "@/lib/server/repo/metrics";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { buildSheets, toCsv, toXlsx } from "@/lib/server/export";

describe("数据导出", () => {
  beforeEach(async () => {
    await resetDb();
    await upsertWeight(7, "2026-11-28", 75.6);
    await upsertBody(7, "2026-11-28", "2026-11-28 12:47:00", { weightKg: 75.6, bodyFatPct: 24.4, bmi: 26.2 }, null);
    await upsertSleep(7, "2026-11-28", { totalMin: 538, score: 81 }, null);
    await createSavedMeal(7, { date: "2026-11-28", mealType: "breakfast", items: [{ name: "小米粥", grams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "dish", dishId: null, edited: false, pickedFromLibrary: false }] });
  });

  it("Excel 每类一个工作表", async () => {
    const sheets = await buildSheets(7, ["body", "meals", "sleep"], "2026-11-01", "2026-11-30");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(new Uint8Array(await toXlsx(sheets)).buffer);
    expect(wb.worksheets.map((w) => w.name)).toEqual(["体重体脂", "饮食", "睡眠"]);
    expect(wb.getWorksheet("体重体脂")!.getRow(2).values).toEqual(expect.arrayContaining(["2026-11-28", 75.6, 24.4, 26.2]));
    expect(wb.getWorksheet("饮食")!.getRow(2).values).toEqual(expect.arrayContaining(["2026-11-28", "早餐", "小米粥", 300, 138]));
  });

  it("CSV 带 BOM 且分段", async () => {
    const csv = toCsv(await buildSheets(7, ["body", "sleep"], "2026-11-01", "2026-11-30"));
    expect(csv.startsWith("﻿体重体脂\n")).toBe(true);
    expect(csv).toContain("\n\n睡眠\n");
  });

  it("只导出本人数据", async () => {
    const sheets = await buildSheets(8, ["body"], "2026-11-01", "2026-11-30");
    expect(sheets[0]!.rows).toEqual([]);
  });
});
