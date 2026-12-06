import { z } from "zod";
import { HttpError } from "../errors";
import { createDraft, DraftOps, parseOps, type DraftKind, type DraftOp } from "./drafts";

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: "object", properties, ...(required.length ? { required } : {}) });

// 写入类工具只生成待确认草稿或提问，绝不直接改数据
export const WRITE_TOOLS = [
  { type: "function", function: { name: "propose_import", description: "把对话中出现的身体数据（含用户粘贴的其他 AI 对话/文本）整理成待确认的入库草稿。rows 每行一条记录，g 取 weight/sleep/bp/glucose/waist/water/workout/activity/body。日期 YYYY-MM-DD。体重 kg、睡眠 totalMin 分钟、血压 sys/dia、血糖 value mmol/L、腰围 cm、喝水 ml、运动 kind/minutes/kcal。activity 日常活动：steps 步数、activeKcal 活动消耗千卡、distanceKm 公里、exerciseMin 分钟、restingHr 静息心率、avgHr 平均心率、avgSpo2 血氧%、avgStress 压力 0-100。body 身体成分（体脂秤指标）：weightKg、bmi、bodyFatPct 体脂率、bodyScore、muscleKg 肌肉量、skeletalMuscleKg 骨骼肌量、fatFreeKg 去脂体重、fatKg、waterKg、proteinKg、muscleRatePct、waterPct、proteinPct、boneKg 骨盐量、bonePct、visceralFat 内脏脂肪等级、bmrKcal 基础代谢、waistHipRatio 腰臀比、bodyAge 身体年龄、heartRate 心率，公斤类单位 kg。activity/body 每行至少填一个指标。只填用户明确给出的数值。", parameters: obj({ rows: { type: "array", items: { type: "object" } } }, ["rows"]) } },
  { type: "function", function: { name: "propose_goal", description: "修改减重目标，生成待确认草稿。targetWeight 目标体重 kg，planDays 计划天数。", parameters: obj({ targetWeight: { type: "number" }, planDays: { type: "integer" } }, ["targetWeight", "planDays"]) } },
  { type: "function", function: { name: "propose_delete", description: "删除已有记录，生成待确认草稿。先用查询工具拿到记录 id，rows 每行 {target: manual|workout|water, id, label}，label 用于展示（如 11月28日 08:10 128/82）。", parameters: obj({ rows: { type: "array", items: { type: "object" } } }, ["rows"]) } },
  { type: "function", function: { name: "ask_user", description: "缺少必要信息无法准确记录时，向用户提一个澄清问题。question 是问题，options 是 2-4 个快捷选项（如 30 分钟/45 分钟/60 分钟）。只在确实必要时提问。", parameters: obj({ question: { type: "string" }, options: { type: "array", items: { type: "string" } } }, ["question"]) } },
];

export const WRITE_TOOL_NAMES = new Set(WRITE_TOOLS.map((t) => t.function.name));

export type WriteResult = {
  result: Record<string, unknown>;
  draft?: { id: number; kind: DraftKind; ops: DraftOp[] };
  question?: { question: string; options: string[] };
};

const ImportRow = z.record(z.string(), z.unknown());

export async function runWriteTool(userId: number, sessionId: number, name: string, args: string): Promise<WriteResult> {
  let a: any;
  try { a = JSON.parse(args || "{}"); } catch { throw new HttpError(400, "INVALID_INPUT"); }
  if (name === "ask_user") {
    const question = String(a.question ?? "").trim().slice(0, 200);
    const options = Array.isArray(a.options) ? a.options.map((x: unknown) => String(x).trim()).filter(Boolean).slice(0, 4) : [];
    if (!question) throw new HttpError(400, "INVALID_INPUT");
    return { result: { status: "question_asked", note: "已向用户提问，等待用户回答后再继续" }, question: { question, options } };
  }
  let kind: DraftKind;
  let ops: DraftOp[];
  if (name === "propose_goal") {
    kind = "goal";
    ops = parseOps([{ g: "goal", targetWeight: a.targetWeight, planDays: a.planDays }]);
  } else if (name === "propose_delete") {
    kind = "delete";
    ops = parseOps(Array.isArray(a.rows) ? a.rows.map((r: any) => ({ g: "delete", target: r.target, id: r.id, label: r.label ?? "" })) : []);
  } else if (name === "propose_import") {
    kind = "import";
    const rows = ImportRow.array().min(1).max(500).safeParse(a.rows);
    if (!rows.success) throw new HttpError(400, "INVALID_INPUT");
    ops = parseOps(rows.data);
    if (ops.some((o) => o.g === "goal" || o.g === "delete")) throw new HttpError(400, "INVALID_INPUT");
  } else {
    throw new HttpError(400, "INVALID_INPUT");
  }
  const id = await createDraft(userId, sessionId, kind, ops);
  return { result: { status: "draft_pending", count: ops.length, note: "已生成待确认草稿，请提示用户在界面核对并确认，不要重复调用写入工具" }, draft: { id, kind, ops } };
}
