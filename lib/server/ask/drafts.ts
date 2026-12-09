import { z } from "zod";
import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import { HttpError } from "../errors";
import { today } from "../time";
import { WORKOUT_KINDS, WorkoutDetailSchema } from "../workout-detail";
import { latestWeight, upsertWeight } from "../repo/weights";
import { mergeActivity, mergeBody, mergeSleep, type ActivityData, type BodyData } from "../repo/metrics";
import { addManual, addWorkout, deleteManual, deleteWorkout } from "../repo/manual";
import { addWater, deleteWater } from "../repo/water";
import { getGoal, saveGoal } from "../repo/goal";

const Date_ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Time = z.string().regex(/^\d{2}:\d{2}$/);
const optNum = (min: number, max: number) => z.number().min(min).max(max).optional();
// 多指标分组至少要给一个指标值，范围与导入页 health-image 保持一致
const hasMetric = (o: Record<string, unknown>) => Object.entries(o).some(([k, v]) => k !== "g" && k !== "date" && k !== "time" && v != null);

// 一条草稿操作＝卡片里一行可编辑记录；g 决定分组与落库方式
export const DraftOp = z.discriminatedUnion("g", [
  z.object({ g: z.literal("weight"), date: Date_, kg: z.number().min(25).max(300) }),
  z.object({
    g: z.literal("sleep"), date: Date_, totalMin: z.number().int().min(30).max(1200),
    score: optNum(0, 100), bedTime: Time.optional(), wakeTime: Time.optional(),
    deepMin: optNum(0, 900), lightMin: optNum(0, 900), remMin: optNum(0, 900),
    awakeCount: optNum(0, 50), awakeMin: optNum(0, 600), efficiencyPct: optNum(0, 100),
    avgHr: optNum(30, 200), avgSpo2: optNum(70, 100), avgResp: optNum(5, 40),
  }),
  z.object({ g: z.literal("bp"), date: Date_, time: Time.optional(), sys: z.number().int().min(60).max(260), dia: z.number().int().min(30).max(160) }),
  z.object({ g: z.literal("glucose"), date: Date_, time: Time.optional(), value: z.number().min(1).max(40), context: z.string().max(32).optional() }),
  z.object({ g: z.literal("waist"), date: Date_, cm: z.number().min(30).max(200) }),
  z.object({ g: z.literal("water"), date: Date_, ml: z.number().int().min(50).max(5000) }),
  z.object({ g: z.literal("workout"), date: Date_, kind: z.enum(WORKOUT_KINDS), minutes: z.number().int().min(0).max(1440).optional(), kcal: z.number().int().min(0).max(10000).optional(), detail: WorkoutDetailSchema.optional() }),
  z.object({
    g: z.literal("activity"), date: Date_,
    steps: optNum(0, 100000), activeKcal: optNum(0, 5000), distanceKm: optNum(0, 200), exerciseMin: optNum(0, 1440),
    restingHr: optNum(30, 200), avgHr: optNum(30, 220), avgSpo2: optNum(70, 100), avgStress: optNum(0, 100),
  }).refine(hasMetric),
  z.object({
    g: z.literal("body"), date: Date_, time: Time.optional(),
    weightKg: optNum(25, 300), bmi: optNum(10, 60), bodyFatPct: optNum(2, 70), bodyScore: optNum(0, 100),
    waterKg: optNum(5, 150), fatKg: optNum(0, 200), boneKg: optNum(0, 10), proteinKg: optNum(0, 50), muscleKg: optNum(5, 150), skeletalMuscleKg: optNum(5, 100), fatFreeKg: optNum(10, 200),
    muscleRatePct: optNum(10, 100), waterPct: optNum(10, 100), proteinPct: optNum(5, 40), bonePct: optNum(1, 10), visceralFat: optNum(1, 60), bmrKcal: optNum(500, 4000),
    waistHipRatio: optNum(0.4, 1.5), bodyAge: optNum(10, 100), heartRate: optNum(30, 220),
  }).refine(hasMetric),
  z.object({ g: z.literal("goal"), targetWeight: z.number().min(25).max(300), planDays: z.number().int().min(7).max(3650) }),
  z.object({ g: z.literal("delete"), target: z.enum(["manual", "workout", "water"]), id: z.number().int().positive(), label: z.string().max(64) }),
]);
export type DraftOp = z.infer<typeof DraftOp>;
export const DraftOps = z.array(DraftOp).min(1).max(500);

// 多指标操作落库前去掉分组/日期/时间键和空值，避免把同日旧指标覆盖成空
const metricData = (op: Record<string, unknown>) => Object.fromEntries(Object.entries(op).filter(([k, v]) => !["g", "date", "time"].includes(k) && v != null));

async function applyOp(userId: number, op: DraftOp) {
  switch (op.g) {
    case "weight": return upsertWeight(userId, op.date, op.kg, "manual");
    case "sleep": return mergeSleep(userId, op.date, metricData(op) as Parameters<typeof mergeSleep>[2]);
    case "bp": return addManual(userId, { type: "bp", measuredAt: `${op.date} ${op.time ?? "08:00"}`, v1: op.sys, v2: op.dia, context: null });
    case "glucose": return addManual(userId, { type: "glucose", measuredAt: `${op.date} ${op.time ?? "08:00"}`, v1: op.value, v2: null, context: op.context ?? null });
    case "waist": return addManual(userId, { type: "waist", measuredAt: `${op.date} 08:00`, v1: op.cm, v2: null, context: null });
    case "water": return addWater(userId, op.date, op.ml);
    case "workout": return addWorkout(userId, { date: op.date, kind: op.kind, minutes: op.minutes ?? 0, kcal: op.kcal ?? 0, detail: op.detail ?? null });
    case "activity": return mergeActivity(userId, op.date, metricData(op) as ActivityData, null);
    case "body": return mergeBody(userId, op.date, `${op.date} ${op.time ?? "08:00"}`, metricData(op) as Partial<BodyData>);
    case "goal": {
      const [goal, weight] = await Promise.all([getGoal(userId), latestWeight(userId)]);
      await saveGoal(userId, { startDate: goal?.startDate ?? today(), startWeight: goal?.startWeight ?? weight?.kg ?? op.targetWeight, targetWeight: op.targetWeight, planDays: op.planDays });
      return;
    }
    case "delete":
      if (op.target === "manual") return deleteManual(userId, op.id);
      if (op.target === "workout") return deleteWorkout(userId, op.id);
      return deleteWater(userId, op.id);
  }
}

// 逐条应用；删除类操作幂等（记录已不存在也算成功）
export async function applyDraft(userId: number, ops: DraftOp[]) {
  for (const op of ops) await applyOp(userId, op);
}

export type DraftKind = "import" | "goal" | "delete";
export type DraftView = { id: number; kind: DraftKind; ops: DraftOp[]; status: "pending" | "confirmed" | "cancelled" };
// mysql2 对 JSON 列可能直接返回对象
const parseOpsCol = (v: unknown): DraftOp[] => (typeof v === "string" ? JSON.parse(v) : v) as DraftOp[];

export async function createDraft(userId: number, sessionId: number, kind: DraftKind, ops: DraftOp[]): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO ask_drafts (session_id, user_id, kind, payload) VALUES (?, ?, ?, ?)", [sessionId, userId, kind, JSON.stringify(ops)]);
  return r.insertId;
}

export async function attachDraftMessage(draftId: number, messageId: number) {
  await database().query("UPDATE ask_drafts SET message_id = ? WHERE id = ?", [messageId, draftId]);
}

export async function getDraft(userId: number, id: number): Promise<(DraftView & { sessionId: number }) | null> {
  const [rows] = await database().query<any[]>("SELECT id, session_id, kind, payload, status FROM ask_drafts WHERE id = ? AND user_id = ?", [id, userId]);
  const r = rows[0];
  if (!r) return null;
  return { id: r.id, sessionId: r.session_id, kind: r.kind, ops: parseOpsCol(r.payload), status: r.status };
}

export async function setDraftStatus(userId: number, id: number, status: "confirmed" | "cancelled") {
  await database().query("UPDATE ask_drafts SET status = ? WHERE id = ? AND user_id = ? AND status = 'pending'", [status, id, userId]);
}

// 按消息批量取草稿，供历史渲染
export async function draftsByMessage(messageIds: number[]): Promise<Map<number, DraftView[]>> {
  const map = new Map<number, DraftView[]>();
  if (!messageIds.length) return map;
  const [rows] = await database().query<any[]>(`SELECT id, message_id, kind, payload, status FROM ask_drafts WHERE message_id IN (${messageIds.map(() => "?").join(",")}) ORDER BY id`, messageIds);
  for (const r of rows) {
    const list = map.get(r.message_id) ?? [];
    list.push({ id: r.id, kind: r.kind, ops: parseOpsCol(r.payload), status: r.status });
    map.set(r.message_id, list);
  }
  return map;
}

export function parseOps(raw: unknown): DraftOp[] {
  // 模型偶尔混用 weight/body 两组的字段名（weightKg↔kg），先归一化再校验，避免一行字段名不对整批被拒
  const norm = (r: unknown) => {
    if (!r || typeof r !== "object") return r;
    const o = r as Record<string, unknown>;
    if (o.g === "weight" && o.kg == null && typeof o.weightKg === "number") return { ...o, kg: o.weightKg };
    if (o.g === "body" && o.weightKg == null && typeof o.kg === "number") return { ...o, weightKg: o.kg };
    return o;
  };
  const p = DraftOps.safeParse(Array.isArray(raw) ? raw.map(norm) : raw);
  if (!p.success) throw new HttpError(400, "INVALID_INPUT");
  return p.data;
}
