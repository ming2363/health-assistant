import { z } from "zod";
import { aiChat } from "../toolbox";
import { HttpError } from "../errors";
import { imageDataUrl } from "../storage";
import { today as todayStr } from "../time";
import { upsertWeight } from "../repo/weights";
import { mergeActivity, upsertBody, upsertSleep } from "../repo/metrics";

const num = (min: number, max: number) => z.number().min(min).max(max).optional();
const Date_ = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const Time = z.string().regex(/^\d{2}:\d{2}$/).optional();

const Body = z.object({
  weightKg: z.number().min(25).max(300), bmi: num(10, 60), bodyFatPct: num(2, 70), bodyScore: num(0, 100),
  waterKg: num(5, 150), fatKg: num(0, 200), boneKg: num(0, 10), proteinKg: num(0, 50), muscleKg: num(5, 150), skeletalMuscleKg: num(5, 100), fatFreeKg: num(10, 200),
  muscleRatePct: num(10, 100), waterPct: num(10, 100), proteinPct: num(5, 40), bonePct: num(1, 10), visceralFat: num(1, 60), bmrKcal: num(500, 4000),
  waistHipRatio: num(0.4, 1.5), bodyAge: num(10, 100), heartRate: num(30, 220),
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
  z.object({ type: z.literal("sleep"), date: Date_, fields: Sleep }),
  z.object({ type: z.literal("activity"), date: Date_, fields: Activity }),
  z.object({ type: z.literal("heart"), date: Date_, fields: Activity }),
  z.object({ type: z.literal("unknown") }),
]);
export type ImportResult = z.infer<typeof ImportResult>;

const PROMPT = (today: string) => `识别这张健康类 App 页面的类型并提取数值，只输出 JSON。今天日期是 ${today}。
类型：
- weight_report（体脂秤体重报告或体重趋势页）：{"type":"weight_report","measuredAt":"YYYY-MM-DD HH:mm","fields":{"weightKg":数字,"bmi","bodyFatPct","bodyScore","waterKg","fatKg","boneKg","proteinKg","muscleKg","skeletalMuscleKg","fatFreeKg","muscleRatePct","waterPct","proteinPct","bonePct","visceralFat","bmrKcal","waistHipRatio","bodyAge","heartRate"}}
- sleep（睡眠日视图，date 用起床那天）：{"type":"sleep","date":"YYYY-MM-DD","fields":{"totalMin":总分钟,"score","bedTime":"HH:mm","wakeTime":"HH:mm","deepMin","lightMin","remMin","awakeCount","awakeMin","efficiencyPct","avgHr","avgSpo2","avgResp"}}
- activity（步数与运动）：{"type":"activity","date":"YYYY-MM-DD","fields":{"steps","activeKcal","distanceKm","exerciseMin"}}
- heart（心率 / 血氧 / 压力）：{"type":"heart","date":"YYYY-MM-DD","fields":{"restingHr","avgHr","avgSpo2","avgStress"}}
- 都不是：{"type":"unknown"}
规则：只填图中明确出现的数值，没出现的字段省略（不要填 null）；「标准体重」「体重控制」等建议性内容不提取；百分比只填数字；年份缺失时用今年（${today.slice(0, 4)}）；图中未标出具体时间时 measuredAt 可填 "${today} 00:00"。`;

// 兼容模型输出的 Markdown 代码块、null 空字段及缺少时分的测量时间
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
  if (o.type === "weight_report") {
    const rawAt = typeof o.measuredAt === "string" ? o.measuredAt.trim() : "";
    if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/.test(rawAt)) {
      o.measuredAt = rawAt;
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(rawAt)) {
      o.measuredAt = `${rawAt} 00:00`;
    } else if (typeof o.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(o.date.trim())) {
      o.measuredAt = `${o.date.trim()} 00:00`;
    } else {
      o.measuredAt = `${today} 00:00`;
    }
  } else if (o.type === "sleep" || o.type === "activity" || o.type === "heart") {
    const rawDate = typeof o.date === "string" ? o.date.trim() : "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(rawDate)) {
      o.date = /^\d{4}-\d{2}-\d{2}/.test(rawDate) ? rawDate.slice(0, 10) : today;
    }
  }
  return o;
}

function parseJsonLoose(text: string): unknown {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try { return JSON.parse(cleaned); } catch { /* 尝试截取 JSON 对象 */ }
  const m = /\{[\s\S]*\}/.exec(cleaned);
  if (m) return JSON.parse(m[0]);
  throw new Error("INVALID_JSON");
}

export async function recognizeHealthImage(userId: number, imagePaths: string | string[]) {
  const paths = Array.isArray(imagePaths) ? imagePaths : [imagePaths];
  const today = todayStr();
  const content: unknown[] = [{ type: "text", text: PROMPT(today) }];
  // 单张图只附图片；长截图先说明各段关系，再按「第 N 段：」+ 图片的顺序附上
  if (paths.length > 1) content.push({ type: "text", text: `下面 ${paths.length} 张图是同一张长截图从上到下切成的 ${paths.length} 段，相邻两段有约 80 像素重叠，重叠处的同一个数值只算一次。` });
  for (const [i, p] of paths.entries()) {
    if (paths.length > 1) content.push({ type: "text", text: `第 ${i + 1} 段：` });
    content.push({ type: "image_url", image_url: { url: await imageDataUrl(userId, p) } });
  }
  const out = await aiChat(userId, {
    purpose: "vision", responseFormat: "json", maxTokens: 1200,
    messages: [{ role: "user", content }],
  });
  let r: ImportResult;
  try {
    r = ImportResult.parse(normalizeRawImport(parseJsonLoose(out.content), today));
  } catch {
    throw new HttpError(422, "NOT_RECOGNIZED");
  }
  if (r.type === "unknown") throw new HttpError(422, "NOT_RECOGNIZED");
  return r;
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
    case "sleep":
      return upsertSleep(userId, item.date, item.fields, img);
    case "activity":
    case "heart":
      return mergeActivity(userId, item.date, item.fields, img);
    default:
      throw new HttpError(400, "INVALID_INPUT");
  }
}
