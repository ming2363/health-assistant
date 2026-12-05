import { aiChat } from "./toolbox";
import { today as todayStr } from "./time";
import { HttpError } from "./errors";
import type { Sex } from "@/lib/calc/budget";

export type ExtractedProfile = {
  sex: Sex | null;
  birthday: string | null;
  heightCm: number | null;
  weight: number | null;
  activity: 1.2 | 1.375 | 1.55 | 1.725 | null;
  targetWeight: number | null;
  planDays: number | null;
  kcalOverride: number | null;
  waterOverride: number | null;
};

const ACTIVITIES = [1.2, 1.375, 1.55, 1.725] as const;

function nearestActivity(v: unknown): 1.2 | 1.375 | 1.55 | 1.725 | null {
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (/久坐|几乎不运动|办公室|sedentary/.test(s)) return 1.2;
    if (/轻度|1[-–~到]3|偶尔|light/.test(s)) return 1.375;
    if (/中度|中等|3[-–~到]5|moderate/.test(s)) return 1.55;
    if (/高强度|每天|6[-–~到]7|体力|heavy|high/.test(s)) return 1.725;
  }
  const n = Number(v);
  if (!Number.isFinite(n) || n < 1.0 || n > 2.2) return null;
  return ACTIVITIES.reduce((best, cur) => (Math.abs(cur - n) < Math.abs(best - n) ? cur : best), ACTIVITIES[0]);
}

function numIn(v: unknown, min: number, max: number, digits = 1): number | null {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(v);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  const p = Math.pow(10, digits);
  return Math.round(n * p) / p;
}

function parseSex(v: unknown): Sex | null {
  if (typeof v !== "string") return null;
  const s = v.trim().toLowerCase();
  if (s === "male" || s === "m" || s === "男" || s === "男性") return "male";
  if (s === "female" || s === "f" || s === "女" || s === "女性") return "female";
  return null;
}

function parseBirthday(raw: unknown, ageRaw: unknown, today: string): string | null {
  if (typeof raw === "string") {
    const m = /^(\d{4})[-/.年](\d{1,2})[-/.月](\d{1,2})/.exec(raw.trim());
    if (m) {
      const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
      if (y >= 1920 && y <= Number(today.slice(0, 4)) && mo >= 1 && mo <= 12 && d >= 1 && d <= 31) {
        return `${y}-${String(mo).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      }
    }
    const ym = /^(\d{4})[-/.年](\d{1,2})/.exec(raw.trim());
    if (ym) {
      const y = Number(ym[1]), mo = Number(ym[2]);
      if (y >= 1920 && y <= Number(today.slice(0, 4)) && mo >= 1 && mo <= 12) {
        return `${y}-${String(mo).padStart(2, "0")}-01`;
      }
    }
  }
  const age = numIn(ageRaw, 5, 110, 0);
  if (age !== null) {
    const year = Number(today.slice(0, 4)) - age;
    return `${year}-01-01`;
  }
  return null;
}

export function sanitizeExtractedProfile(raw: Record<string, unknown>, today = todayStr()): ExtractedProfile {
  // 兼容身高以米为单位（如 1.75）
  let heightVal = raw.heightCm ?? raw.height;
  if (typeof heightVal === "number" && heightVal >= 1.0 && heightVal <= 2.3) heightVal = heightVal * 100;

  return {
    sex: parseSex(raw.sex ?? raw.gender),
    birthday: parseBirthday(raw.birthday, raw.age, today),
    heightCm: numIn(heightVal, 100, 230, 1),
    weight: numIn(raw.weight ?? raw.weightKg, 30, 250, 1),
    activity: nearestActivity(raw.activity ?? raw.activityLevel),
    targetWeight: numIn(raw.targetWeight ?? raw.targetWeightKg, 30, 250, 1),
    planDays: numIn(raw.planDays, 7, 1000, 0),
    kcalOverride: numIn(raw.kcalOverride ?? raw.dailyKcal, 800, 5000, 0),
    waterOverride: numIn(raw.waterOverride ?? raw.dailyWaterMl, 500, 6000, 0),
  };
}

export function countExtractedFields(p: ExtractedProfile): number {
  return Object.values(p).filter((v) => v !== null).length;
}

function safeJsonObject(text: string): Record<string, unknown> {
  const cleaned = text.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const v = JSON.parse(cleaned);
    if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
  } catch { /* 尝试截取首个 JSON 对象 */ }
  const m = /\{[\s\S]*\}/.exec(cleaned);
  if (m) {
    try {
      const v = JSON.parse(m[0]);
      if (v && typeof v === "object" && !Array.isArray(v)) return v as Record<string, unknown>;
    } catch { /* 忽略 */ }
  }
  return {};
}

const PROMPT = (today: string) => `请从用户提供的文字或截图中，提取健康个人档案字段，严格只返回一个 JSON 对象，不要附加任何解释或 Markdown。
今天日期是 ${today}。未提及或无法判断的字段一律填 null，严禁猜测编造。

字段规范：
- sex: "male" 或 "female" 或 null
- birthday: "YYYY-MM-DD" 或 null（若只给出出生年月则补 -01；若只给出年龄则留 null 并填写 age）
- age: 整数年龄或 null
- heightCm: 身高厘米数（100–230，如给出米请换算成厘米）或 null
- weight: 当前体重公斤数（30–250，注意「斤」需除以 2 换算成公斤）或 null
- activity: 日常活动量系数，只能是 1.2（久坐/办公室几乎不运动）、1.375（轻度/每周运动1-3天）、1.55（中度/每周3-5天）、1.725（高强度/每周6-7天或体力劳动）或 null
- targetWeight: 目标体重公斤数（30–250，注意「斤」需除以 2 换算成公斤）或 null
- planDays: 计划达成天数（7–1000，如给出月数按 30 天/月、周数按 7 天/周、目标日期则按距离 ${today} 的天数换算）或 null
- kcalOverride: 仅当原文明确指定每日热量目标千卡数（800–5000）时填写，否则 null
- waterOverride: 仅当原文明确指定每日喝水目标毫升数（500–6000，升需乘以 1000）时填写，否则 null`;

export async function extractProfileFromInput(
  userId: number,
  input: { text?: string; images?: Array<{ mime: string; base64: string }> },
  today = todayStr(),
): Promise<{ extracted: ExtractedProfile; count: number; model: string }> {
  const text = (input.text ?? "").trim();
  const images = (input.images ?? []).slice(0, 3);
  if (!text && !images.length) throw new HttpError(400, "EMPTY_INPUT");

  const hasImages = images.length > 0;
  const userContent = hasImages
    ? [
        { type: "text", text: text ? `${PROMPT(today)}\n\n用户补充文字：\n${text}` : PROMPT(today) },
        ...images.map((img) => ({ type: "image_url", image_url: { url: `data:${img.mime};base64,${img.base64}` } })),
      ]
    : `${PROMPT(today)}\n\n用户提供的资料：\n${text}`;

  const res = await aiChat(userId, {
    purpose: hasImages ? "vision" : "text",
    messages: [{ role: "user", content: userContent }],
    responseFormat: "json",
    maxTokens: 1024,
    toolChoice: "none",
    extra: { enable_thinking: false },
  });

  const extracted = sanitizeExtractedProfile(safeJsonObject(res.content), today);
  return { extracted, count: countExtractedFields(extracted), model: res.model };
}
