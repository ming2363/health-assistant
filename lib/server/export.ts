import ExcelJS from "exceljs";
import { database } from "./db";
import { mealsBetween } from "./repo/meals";
import { activitySeries, sleepSeries, type BodyData } from "./repo/metrics";
import { MEAL_LABEL } from "@/lib/calc/meal-type";
import { manualBetween, workoutsBetween, type ManualRow } from "./repo/manual";
import { getCheckup, listCheckups } from "./repo/checkups";

export type ExportType = "body" | "meals" | "sleep" | "activity" | "manual" | "checkup";
type Sheet = { name: string; header: string[]; rows: Array<Array<string | number>> };
const v = (x: number | string | undefined | null) => (x == null ? "" : x);

async function bodySheet(userId: number, from: string, to: string): Promise<Sheet> {
  const [rows] = await database().query<any[]>(
    `SELECT DATE_FORMAT(w.date, '%Y-%m-%d') AS date, w.weight_kg, b.data FROM weights w
       LEFT JOIN body_compositions b ON b.user_id = w.user_id AND b.date = w.date
      WHERE w.user_id = ? AND w.date BETWEEN ? AND ? ORDER BY w.date`,
    [userId, from, to],
  );
  return {
    name: "体重体脂", header: ["日期", "体重(公斤)", "体脂率(%)", "BMI", "肌肉量(公斤)", "内脏脂肪等级", "基础代谢(千卡)"],
    rows: rows.map((r) => { const d: Partial<BodyData> = r.data ? (typeof r.data === "string" ? JSON.parse(r.data) : r.data) : {}; return [r.date, Number(r.weight_kg), v(d.bodyFatPct), v(d.bmi), v(d.muscleKg), v(d.visceralFat), v(d.bmrKcal)]; }),
  };
}

export async function buildSheets(userId: number, types: ExportType[], from: string, to: string): Promise<Sheet[]> {
  const out: Sheet[] = [];
  for (const t of types) {
    if (t === "body") out.push(await bodySheet(userId, from, to));
    if (t === "meals") {
      const meals = await mealsBetween(userId, from, to);
      out.push({ name: "饮食", header: ["日期", "餐次", "食物", "克数", "热量(千卡)", "蛋白质(克)", "碳水(克)", "脂肪(克)"],
        rows: meals.flatMap((m) => m.items.map((i) => [m.date, MEAL_LABEL[m.mealType], i.name, i.grams, i.kcal, i.protein, i.carb, i.fat])) });
    }
    if (t === "sleep") {
      const s = await sleepSeries(userId, from, to);
      out.push({ name: "睡眠", header: ["日期", "总时长(分钟)", "评分", "入睡", "起床", "深睡(分钟)", "浅睡(分钟)", "快速眼动(分钟)", "平均心率", "平均血氧(%)"],
        rows: s.map((x) => [x.date, x.totalMin, v(x.score), v(x.bedTime), v(x.wakeTime), v(x.deepMin), v(x.lightMin), v(x.remMin), v(x.avgHr), v(x.avgSpo2)]) });
    }
    if (t === "activity") {
      const a = await activitySeries(userId, from, to);
      out.push({ name: "运动与心率", header: ["日期", "步数", "活动消耗(千卡)", "距离(公里)", "运动时长(分钟)", "静息心率", "平均血氧(%)", "平均压力"],
        rows: a.map((x) => [x.date, v(x.steps), v(x.activeKcal), v(x.distanceKm), v(x.exerciseMin), v(x.restingHr), v(x.avgSpo2), v(x.avgStress)]) });
    }
    if (t === "manual") {
      const rows = await manualBetween(userId, from, to);
      const label: Record<string, string> = { bp: "血压", glucose: "血糖", waist: "腰围" };
      const value = (r: ManualRow) => (r.type === "bp" ? `${r.v1}/${r.v2} mmHg` : r.type === "glucose" ? `${r.v1} mmol/L` : `${r.v1} 厘米`);
      out.push({ name: "血压血糖腰围", header: ["时间", "类型", "数值", "备注"], rows: rows.map((r) => [r.measuredAt, label[r.type]!, value(r), r.context ?? ""]) });
      const ws = await workoutsBetween(userId, from, to);
      out.push({ name: "手动运动", header: ["日期", "类型", "时长(分钟)", "消耗(千卡)"], rows: ws.map((w) => [w.date, w.kind, w.minutes, w.kcal]) });
    }
    if (t === "checkup") {
      const rows: Array<Array<string | number>> = [];
      for (const c of (await listCheckups(userId)).filter((x) => x.status === "done" && x.reportDate && x.reportDate >= from && x.reportDate <= to)) {
        const d = await getCheckup(userId, c.id);
        for (const i of d!.items) rows.push([d!.reportDate!, i.category, i.name, i.value, i.unit, i.refRange, i.flag === "high" ? "↑" : i.flag === "low" ? "↓" : ""]);
      }
      out.push({ name: "体检报告", header: ["体检日期", "项目", "指标", "结果", "单位", "参考范围", "异常"], rows });
    }
  }
  return out;
}

export async function toXlsx(sheets: Sheet[]): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name);
    ws.addRow(s.header).font = { bold: true };
    s.rows.forEach((r) => ws.addRow(r));
    ws.columns.forEach((c) => (c.width = 14));
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

const cell = (x: string | number) => { const s = String(x); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
export function toCsv(sheets: Sheet[]): string {
  return "﻿" + sheets.map((s) => [s.name, s.header.map(cell).join(","), ...s.rows.map((r) => r.map(cell).join(","))].join("\n")).join("\n\n");
}
