import { z } from "zod";

export const WORKOUT_KINDS = ["快走", "跑步", "骑行", "力量训练", "游泳", "跳绳", "瑜伽", "徒步", "球类", "其他"] as const;
export type WorkoutKind = (typeof WORKOUT_KINDS)[number];

// 运动详情指标与逐点曲线。字段全部可选：只存图中明确出现的内容。
// series 为按时间采样的逐点曲线（心率/配速/步频/速度），前端画折线图。
const n = (min: number, max: number) => z.number().min(min).max(max);
const opt = (min: number, max: number) => n(min, max).optional();
const series = (max: number) => z.array(n(0, max)).max(2000).optional();

export const WorkoutDetailSchema = z.object({
  name: z.string().max(40).optional(),
  time: z.string().regex(/^\d{2}:\d{2}$/).optional(),
  seconds: z.number().int().min(1).max(86400).optional(),
  main: z.object({ v: z.string().max(20), u: z.string().max(10) }).optional(),
  kcalTotal: opt(0, 10000),
  steps: z.number().int().min(0).max(200000).optional(),
  hr: z.object({ avg: n(30, 230), max: n(30, 240) }).optional(),
  zones: z.array(z.number().int().min(0).max(86400)).max(5).optional(),
  pace: z.object({ avg: n(1, 3600), best: n(1, 3600), per: z.string().max(10) }).optional(),
  splits: z.array(z.number().int().min(1).max(7200)).max(100).optional(),
  cadence: z.object({ avg: n(0, 300), max: n(0, 400) }).optional(),
  stride: z.object({ avg: n(0, 300), max: n(0, 400) }).optional(),
  swim: z.object({
    stroke: z.string().max(20).optional(), laps: opt(0, 500), strokes: opt(0, 5000),
    rateAvg: opt(0, 100), rateMax: opt(0, 200), swolfAvg: opt(0, 500), swolfBest: opt(0, 500),
  }).optional(),
  laps: z.array(z.object({ s: n(1, 7200), swolf: opt(0, 500) })).max(200).optional(),
  effect: z.object({
    // 模型常只给数值不给文字评级，t 可选
    aer: z.object({ v: n(0, 5), t: z.string().max(10).optional() }).optional(),
    ana: z.object({ v: n(0, 5), t: z.string().max(10).optional() }).optional(),
  }).optional(),
  load: opt(0, 1000), rec: opt(0, 200), vit: opt(0, 100),
  series: z.object({ hr: series(250), pace: series(3600), cadence: series(400), speed: series(100) }).optional(),
});
export type WorkoutDetail = z.infer<typeof WorkoutDetailSchema>;
