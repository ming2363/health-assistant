import { z } from "zod";
import { aiChat, aiModels } from "../toolbox";
import { HttpError } from "../errors";
import { imageDataUrl } from "../storage";
import { today as todayStr } from "../time";
import { upsertWeight } from "../repo/weights";
import { mergeActivity, upsertBody, upsertSleep } from "../repo/metrics";
import { addWorkout } from "../repo/manual";
import { WorkoutDetailSchema, WORKOUT_KINDS } from "../workout-detail";
import type { DraftOp } from "../ask/drafts";

const num = (min: number, max: number) => z.number().min(min).max(max).optional();
const Date_ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Time = z.string().regex(/^\d{2}:\d{2}$/).optional();

const Body = z.object({
  weightKg: z.number().min(25).max(300), bmi: num(10, 60), bodyFatPct: num(2, 70), bodyScore: num(0, 100),
  waterKg: num(5, 150), fatKg: num(0, 200), boneKg: num(0, 10), proteinKg: num(0, 50), muscleKg: num(5, 150), skeletalMuscleKg: num(5, 100), fatFreeKg: num(10, 200),
  muscleRatePct: num(10, 100), waterPct: num(10, 100), proteinPct: num(5, 40), bonePct: num(1, 10), visceralFat: num(1, 60), bmrKcal: num(500, 4000),
  waistHipRatio: num(0.4, 1.5), bodyAge: num(10, 100), heartRate: num(30, 220),
});
const WeightHistoryRecord = z.object({
  date: Date_,
  time: Time,
  weightKg: z.number().min(25).max(300),
  bmi: num(10, 60),
  bodyFatPct: num(2, 70),
});
const Sleep = z.object({
  totalMin: z.number().int().min(30).max(1200), score: num(0, 100), bedTime: Time, wakeTime: Time, deepMin: num(0, 900), lightMin: num(0, 900), remMin: num(0, 900),
  awakeCount: num(0, 50), awakeMin: num(0, 600), efficiencyPct: num(0, 100), avgHr: num(30, 200), avgSpo2: num(70, 100), avgResp: num(5, 40),
});
const Activity = z.object({
  steps: num(0, 100000), activeKcal: num(0, 5000), distanceKm: num(0, 200), exerciseMin: num(0, 1440),
  restingHr: num(30, 200), avgHr: num(30, 220), avgSpo2: num(70, 100), avgStress: num(0, 100),
});

export const ImportResult = z.discriminatedUnion("type", [
  z.object({ type: z.literal("weight_report"), measuredAt: z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/), fields: Body }),
  z.object({ type: z.literal("weight_history"), records: z.array(WeightHistoryRecord).min(1).max(200) }),
  z.object({ type: z.literal("sleep"), date: Date_, fields: Sleep }),
  z.object({ type: z.literal("activity"), date: Date_, fields: Activity }),
  z.object({ type: z.literal("heart"), date: Date_, fields: Activity }),
  z.object({ type: z.literal("workout"), date: Date_, kind: z.enum(WORKOUT_KINDS), minutes: z.number().int().min(1).max(1440).optional(), kcal: z.number().int().min(0).max(10000).optional(), detail: WorkoutDetailSchema.optional() }),
  z.object({ type: z.literal("meal") }),
  z.object({ type: z.literal("unknown"), desc: z.string().max(300).optional() }),
]);
export type ImportResult = z.infer<typeof ImportResult>;

const PROMPT = (today: string) => `识别这张健康类 App 页面的类型并提取数值，只输出 JSON。今天日期是 ${today}。
类型：
- weight_history（包含多条不同日期的历史体重列表、多日体重记录或标注了多个日期体重数值的趋势图）：{"type":"weight_history","records":[{"date":"YYYY-MM-DD","time":"HH:mm","weightKg":数字,"bmi":可选,"bodyFatPct":可选}]}
- weight_report（单次体脂秤体重报告，或只有一条当前体重/体脂详情的页面）：{"type":"weight_report","measuredAt":"YYYY-MM-DD HH:mm","fields":{"weightKg":数字,"bmi","bodyFatPct","bodyScore","waterKg","fatKg","boneKg","proteinKg","muscleKg","skeletalMuscleKg","fatFreeKg","muscleRatePct","waterPct","proteinPct","bonePct","visceralFat","bmrKcal","waistHipRatio","bodyAge","heartRate"}}
- sleep（睡眠日视图，date 用起床那天）：{"type":"sleep","date":"YYYY-MM-DD","fields":{"totalMin":总分钟,"score","bedTime":"HH:mm","wakeTime":"HH:mm","deepMin","lightMin","remMin","awakeCount","awakeMin","efficiencyPct","avgHr","avgSpo2","avgResp"}}
- activity（步数与运动）：{"type":"activity","date":"YYYY-MM-DD","fields":{"steps","activeKcal","distanceKm","exerciseMin"}}
- heart（心率 / 血氧 / 压力）：{"type":"heart","date":"YYYY-MM-DD","fields":{"restingHr","avgHr","avgSpo2","avgStress"}}
- workout（单次运动记录详情页，如跑步/游泳/骑行/力量训练，含时长、距离、配速、心率区间、分段、步频、训练效果等）：{"type":"workout","date":"YYYY-MM-DD","kind":"跑步","minutes":整数分钟,"kcal":活动消耗千卡,"detail":{"name":"室内跑步","time":"HH:mm","seconds":总秒数,"main":{"v":"5.29","u":"公里"},"kcalTotal":总消耗,"steps":步数,"hr":{"avg":平均心率,"max":最大心率},"zones":[热身,燃脂,有氧,无氧,极限五个区间秒数],"pace":{"avg":平均配速秒,"best":最快配速秒,"per":"公里"},"splits":[每公里配速秒],"cadence":{"avg","max"},"stride":{"avg厘米","max厘米"},"swim":{"stroke":"蛙泳","laps":趟数,"strokes":划水次数,"rateAvg","rateMax","swolfAvg","swolfBest"},"laps":[{"s":每趟秒,"swolf"}],"effect":{"aer":{"v":0到5,"t":"改善"},"ana":{"v","t"}},"load":训练负荷,"rec":恢复小时,"vit":元气值,"series":{"hr":[逐点心率],"pace":[逐点配速秒],"cadence":[逐点步频],"speed":[逐点速度公里每小时]}}}
- meal（饭菜/食物/饮品的实拍照片，不是 App 截图；牛奶、酸奶、水果、饮料、包装食品等单样食物也归这类；同一餐的多张照片也归这类）：{"type":"meal"}
- 都不是：{"type":"unknown","desc":"用一句话客观描述图片里实际是什么"}
规则：
1. 若截图里有 2 条及以上不同日期的体重记录，优先输出 weight_history 并逐条完整提取；只有单条体重详情时输出 weight_report。
2. 体重统一换算为公斤（kg）：图中若是「斤」除以 2，若是「lb/磅」乘以 0.4536，保留 1 位小数。
3. 只填图中明确出现的数值，没出现的字段省略（不要填 null）；「标准体重」「体重控制」等建议性内容不提取；百分比只填数字。
4. 缺年份时（如 11月28日、11/28），若月日晚于今天（${today.slice(5)}）则按去年（${Number(today.slice(0, 4)) - 1}），否则按今年（${today.slice(0, 4)}）；单次报告图中未标具体时间时 measuredAt 填 "${today} 00:00"。
5. workout 的 kind 只能是 快走/跑步/骑行/力量训练/游泳/跳绳/瑜伽/徒步/球类/其他 之一（「室内跑步」归跑步、「泳池游泳」归游泳、「哑铃」归力量训练）；minutes 按总时长四舍五入到分钟，kcal 取活动消耗（非总消耗）；列表行通常只有名称+距离或千卡+日期，没有的 minutes/kcal 直接省略、不要估算，距离填 detail.main（如 {"v":"5.29","u":"公里"}）。
6. workout 的 detail 只填图中出现的指标；配速统一换算成整数秒（秒/公里 或 秒/100米）；zones 固定按热身/燃脂/有氧/无氧/极限顺序填秒数。
7. 若运动页含心率/配速/步频/速度曲线图，沿时间轴均匀采样约 30 个点填入 detail.series 对应数组（读不到的曲线省略）；没有曲线图就不要输出 series。
8. 若页面是多条记录的列表或多日汇总（如运动记录列表、多日睡眠柱状图、多日步数列表），输出 JSON 数组，每个元素按对应类型的格式各带自己的 date；只有单条记录时仍输出单个对象。`;

const pad2 = (n: number) => String(n).padStart(2, "0");

function validYmd(y: number, m: number, d: number): string | null {
  if (y < 1990 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== m - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

// 规范化多种日期格式（YYYY-MM-DD、YYYY/M/D、YYYY年M月D日、M月D日、M/D）
function normalizeDate(raw: unknown, today: string): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  const full = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})日?/.exec(s);
  if (full) return validYmd(Number(full[1]), Number(full[2]), Number(full[3]));
  const md = /^(\d{1,2})[-/.月](\d{1,2})日?$/.exec(s);
  if (md) {
    const m = Number(md[1]), d = Number(md[2]);
    const todayYear = Number(today.slice(0, 4));
    const todayMd = today.slice(5);
    const candMd = `${pad2(m)}-${pad2(d)}`;
    const y = candMd > todayMd ? todayYear - 1 : todayYear;
    return validYmd(y, m, d);
  }
  return null;
}

function normalizeTime(raw: unknown): string | undefined {
  if (typeof raw !== "string") return undefined;
  const m = /(\d{1,2}):(\d{2})/.exec(raw.trim());
  if (!m) return undefined;
  const hh = Number(m[1]), mm = Number(m[2]);
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59) return undefined;
  return `${pad2(hh)}:${pad2(mm)}`;
}

function toFiniteNumber(v: unknown): number | undefined {
  if (typeof v === "number") return Number.isFinite(v) ? v : undefined;
  if (typeof v === "string" && v.trim() !== "") {
    const n = Number(v.trim());
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

// 运动名称归一到固定类型（「室内跑步」→跑步、「哑铃」→力量训练）
function mapWorkoutKind(raw: unknown): string {
  const s = typeof raw === "string" ? raw : "";
  if ((WORKOUT_KINDS as readonly string[]).includes(s)) return s;
  if (/徒步/.test(s)) return "徒步";
  if (/跑/.test(s)) return "跑步";
  if (/游|泳/.test(s)) return "游泳";
  if (/骑|单车/.test(s)) return "骑行";
  if (/走/.test(s)) return "快走";
  if (/力量|哑铃|杠铃|器械/.test(s)) return "力量训练";
  if (/绳/.test(s)) return "跳绳";
  if (/瑜伽/.test(s)) return "瑜伽";
  if (/球/.test(s)) return "球类";
  return "其他";
}

// 递归去掉模型输出里的 null/空串，避免可选字段被 null 顶掉
function stripNulls(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripNulls).filter((x) => x !== null && x !== undefined);
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
      if (val === null || val === undefined || val === "") continue;
      out[k] = stripNulls(val);
    }
    return out;
  }
  return v;
}

// 兼容模型输出的 Markdown 代码块、null 空字段、多种日期格式及历史体重列表
export function normalizeRawImport(raw: unknown, today = todayStr()): unknown {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return raw;
  const o: Record<string, unknown> = { ...(raw as Record<string, unknown>) };
  if (o.fields && typeof o.fields === "object" && !Array.isArray(o.fields)) {
    const clean: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(o.fields as Record<string, unknown>)) {
      if (v !== null && v !== undefined && v !== "") clean[k] = v;
    }
    o.fields = clean;
  }
  if (o.type === "weight_history") {
    const src = Array.isArray(o.records) ? o.records : Array.isArray(o.items) ? o.items : Array.isArray(o.rows) ? o.rows : [];
    const byDate = new Map<string, { date: string; time?: string; weightKg: number; bmi?: number; bodyFatPct?: number }>();
    for (const row of src) {
      if (!row || typeof row !== "object") continue;
      const r = row as Record<string, unknown>;
      const date = normalizeDate(r.date ?? r.measuredAt ?? r.day, today);
      const weightKg = toFiniteNumber(r.weightKg ?? r.weight ?? r.kg);
      if (!date || weightKg == null || weightKg < 25 || weightKg > 300) continue;
      const time = normalizeTime(r.time ?? (typeof r.measuredAt === "string" ? r.measuredAt : undefined));
      const bmi = toFiniteNumber(r.bmi);
      const bodyFatPct = toFiniteNumber(r.bodyFatPct ?? r.bodyFat);
      const rec: { date: string; time?: string; weightKg: number; bmi?: number; bodyFatPct?: number } = {
        date,
        weightKg: Math.round(weightKg * 10) / 10,
      };
      if (time) rec.time = time;
      if (bmi != null && bmi >= 10 && bmi <= 60) rec.bmi = Math.round(bmi * 10) / 10;
      if (bodyFatPct != null && bodyFatPct >= 2 && bodyFatPct <= 70) rec.bodyFatPct = Math.round(bodyFatPct * 10) / 10;
      const prev = byDate.get(date);
      if (!prev || (rec.time && (!prev.time || rec.time >= prev.time))) {
        byDate.set(date, rec);
      }
    }
    o.records = [...byDate.values()].sort((a, b) => b.date.localeCompare(a.date));
    return o;
  }
  if (o.type === "weight_report") {
    const rawAt = typeof o.measuredAt === "string" ? o.measuredAt.trim() : "";
    const datePart = normalizeDate(rawAt, today) ?? normalizeDate(o.date, today) ?? today;
    const timePart = normalizeTime(rawAt) ?? "00:00";
    o.measuredAt = `${datePart} ${timePart}`;
  } else if (o.type === "sleep" || o.type === "activity" || o.type === "heart") {
    o.date = normalizeDate(o.date, today) ?? today;
  } else if (o.type === "workout") {
    o.date = normalizeDate(o.date, today) ?? today;
    o.kind = mapWorkoutKind(o.kind);
    const min = toFiniteNumber(o.minutes); if (min != null) o.minutes = Math.round(min);
    const kc = toFiniteNumber(o.kcal); if (kc != null) o.kcal = Math.round(kc);
    if (o.detail && typeof o.detail === "object") o.detail = stripNulls(o.detail);
  }
  return o;
}

function parseJsonLoose(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(cleaned); } catch { /* 尝试截取 JSON 对象 */ }
  const m = (cleaned.startsWith("[") ? /\[[\s\S]*\]/ : /\{[\s\S]*\}/).exec(cleaned);
  if (m) return JSON.parse(m[0]);
  throw new Error("INVALID_JSON");
}

// 一张图可能含多条记录（运动列表、多日睡眠），返回识别出的全部结果
export async function recognizeHealthImage(userId: number, imagePaths: string | string[]): Promise<ImportResult[]> {
  const paths = Array.isArray(imagePaths) ? imagePaths : [imagePaths];
  const today = todayStr();
  const content: unknown[] = [{ type: "text", text: PROMPT(today) }];
  // 单张图只附图片；多图先说明可能是长截图分段或同一餐多张照片，再按「第 N 段：」+ 图片的顺序附上
  if (paths.length > 1) content.push({ type: "text", text: `下面 ${paths.length} 张图可能是同一张长截图从上到下切成的 ${paths.length} 段（相邻两段有约 80 像素重叠，重叠处的同一个数值只算一次），也可能是同一餐的 ${paths.length} 张不同角度照片（这种情况输出 meal）。` });
  for (const [i, p] of paths.entries()) {
    if (paths.length > 1) content.push({ type: "text", text: `第 ${i + 1} 段：` });
    content.push({ type: "image_url", image_url: { url: await imageDataUrl(userId, p) } });
  }
  // 个别模型会把提示词原样回显成数组而不作答（HTTP 仍 200）；解析失败就换下一个视觉模型重试
  const queue: Array<string | undefined> = [undefined, ...(await aiModels("vision", userId)).map((m) => m.model)];
  const tried = new Set<string>();
  // 判为 unknown 时留下模型对图片内容的客观描述，供问答侧围绕图片本身作答
  let unknownDesc = "";
  for (const model of queue) {
    if (model && tried.has(model)) continue;
    const out = await aiChat(userId, {
      purpose: "vision", model, responseFormat: "json", maxTokens: 4000,
      messages: [{ role: "user", content }],
    });
    tried.add(out.model || model || "");
    let raw: unknown;
    try { raw = parseJsonLoose(out.content); } catch {
      console.error(`[vision] ${out.model || model} 输出不是 JSON：`, out.content.slice(0, 300));
      continue;
    }
    let arr = Array.isArray(raw) ? raw : [raw];
    // 模型有时直接输出不带 type 的体重记录数组，归一成 weight_history
    if (Array.isArray(raw) && raw.length && raw.every((x) => x && typeof x === "object" && !("type" in x) && "weightKg" in x)) {
      arr = [{ type: "weight_history", records: raw }];
    }
    const ok: ImportResult[] = [];
    for (const x of arr) {
      const p = ImportResult.safeParse(normalizeRawImport(x, today));
      if (p.success) {
        if (p.data.type !== "unknown") ok.push(p.data);
        else if (p.data.desc) unknownDesc = p.data.desc;
      }
      else console.error(`[vision] ${out.model || model} 字段校验未过：`, JSON.stringify(x).slice(0, 300));
    }
    if (ok.length) return ok;
    // 模型明确判 unknown（单对象）时不再换模型重试
    if (!Array.isArray(raw) && (raw as { type?: unknown } | null)?.type === "unknown") break;
  }
  throw new HttpError(422, "NOT_RECOGNIZED", unknownDesc || undefined);
}

// 识别结果转问答草稿操作：与 saveImport 的落库范围一致（体重报告同时写体重历史和身体成分）
export function importToOps(r: ImportResult): DraftOp[] {
  switch (r.type) {
    case "weight_report": {
      const date = r.measuredAt.slice(0, 10);
      return [
        { g: "weight", date, kg: r.fields.weightKg },
        { g: "body", date, time: r.measuredAt.slice(11), ...r.fields },
      ];
    }
    case "weight_history":
      return r.records.flatMap((rec) => [
        { g: "weight" as const, date: rec.date, kg: rec.weightKg },
        ...(rec.bmi != null || rec.bodyFatPct != null
          ? [{ g: "body" as const, date: rec.date, time: rec.time, weightKg: rec.weightKg, bmi: rec.bmi, bodyFatPct: rec.bodyFatPct }]
          : []),
      ]);
    case "sleep":
      return [{ g: "sleep", date: r.date, ...r.fields }];
    case "activity":
    case "heart":
      return [{ g: "activity", date: r.date, ...r.fields }];
    case "workout":
      return [{ g: "workout", date: r.date, kind: r.kind, ...(r.minutes != null ? { minutes: r.minutes } : {}), ...(r.kcal != null ? { kcal: r.kcal } : {}), ...(r.detail ? { detail: r.detail } : {}) }];
    default:
      return [];
  }
}

export async function saveImport(userId: number, item: ImportResult & { imagePath?: string | null }) {
  const img = item.imagePath || null;
  switch (item.type) {
    case "weight_report": {
      const date = item.measuredAt.slice(0, 10);
      await upsertWeight(userId, date, item.fields.weightKg, img ? "import" : "manual");
      await upsertBody(userId, date, `${item.measuredAt}:00`, item.fields, img);
      return;
    }
    case "weight_history": {
      const source = img ? "import" : "manual";
      for (const r of item.records) {
        await upsertWeight(userId, r.date, r.weightKg, source);
        if (r.bmi != null || r.bodyFatPct != null) {
          await upsertBody(
            userId,
            r.date,
            `${r.date} ${r.time ?? "00:00"}:00`,
            { weightKg: r.weightKg, ...(r.bmi != null ? { bmi: r.bmi } : {}), ...(r.bodyFatPct != null ? { bodyFatPct: r.bodyFatPct } : {}) },
            img,
          );
        }
      }
      return;
    }
    case "sleep":
      return upsertSleep(userId, item.date, item.fields, img);
    case "activity":
    case "heart":
      return mergeActivity(userId, item.date, item.fields, img);
    case "workout":
      await addWorkout(userId, { date: item.date, kind: item.kind, minutes: item.minutes ?? 0, kcal: item.kcal ?? 0, detail: item.detail ?? null });
      return;
    default:
      throw new HttpError(400, "INVALID_INPUT");
  }
}
