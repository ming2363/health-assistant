import { database } from "../db";

export type BodyData = { weightKg: number; bmi?: number; bodyFatPct?: number; bodyScore?: number; waterKg?: number; fatKg?: number; boneKg?: number; proteinKg?: number; muscleKg?: number; skeletalMuscleKg?: number; fatFreeKg?: number; muscleRatePct?: number; waterPct?: number; proteinPct?: number; bonePct?: number; visceralFat?: number; bmrKcal?: number; waistHipRatio?: number; bodyAge?: number; heartRate?: number };
export type SleepData = { totalMin: number; score?: number; bedTime?: string; wakeTime?: string; deepMin?: number; lightMin?: number; remMin?: number; awakeCount?: number; awakeMin?: number; efficiencyPct?: number; avgHr?: number; avgSpo2?: number; avgResp?: number };
export type ActivityData = { steps?: number; activeKcal?: number; distanceKm?: number; exerciseMin?: number; restingHr?: number; avgHr?: number; avgSpo2?: number; avgStress?: number };

const parse = <T>(v: unknown): T => (typeof v === "string" ? JSON.parse(v) : v) as T;

export async function upsertBody(userId: number, date: string, measuredAt: string, data: BodyData, imagePath: string | null) {
  await database().query(
    "INSERT INTO body_compositions (user_id, date, measured_at, data, image_path) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE measured_at = VALUES(measured_at), data = VALUES(data), image_path = VALUES(image_path)",
    [userId, date, measuredAt, JSON.stringify(data), imagePath],
  );
}

export async function latestBody(userId: number): Promise<{ date: string; measuredAt: string; data: BodyData } | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, DATE_FORMAT(measured_at, '%Y-%m-%d %H:%i') AS m, data FROM body_compositions WHERE user_id = ? ORDER BY date DESC LIMIT 1", [userId]);
  return rows[0] ? { date: rows[0].date, measuredAt: rows[0].m, data: parse<BodyData>(rows[0].data) } : null;
}

// 数据页「较昨日/较上次」对比用：最新一条之前的那次测量
export async function prevBody(userId: number, beforeDate: string): Promise<{ date: string; data: BodyData } | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data FROM body_compositions WHERE user_id = ? AND date < ? ORDER BY date DESC LIMIT 1", [userId, beforeDate]);
  return rows[0] ? { date: rows[0].date, data: parse<BodyData>(rows[0].data) } : null;
}

// 当日详情：带原始截图路径的单日记录
export async function bodyOfDay(userId: number, date: string): Promise<{ date: string; measuredAt: string; data: BodyData; imagePath: string | null } | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, DATE_FORMAT(measured_at, '%Y-%m-%d %H:%i') AS m, data, image_path AS img FROM body_compositions WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? { date: rows[0].date, measuredAt: rows[0].m, data: parse<BodyData>(rows[0].data), imagePath: rows[0].img } : null;
}

export async function sleepOfDay(userId: number, date: string): Promise<(SleepData & { date: string; imagePath: string | null }) | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data, image_path AS img FROM sleeps WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? { date: rows[0].date, ...parse<SleepData>(rows[0].data), imagePath: rows[0].img } : null;
}

export async function activityOfDayFull(userId: number, date: string): Promise<(ActivityData & { date: string; imagePath: string | null }) | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data, image_path AS img FROM activities WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? { date: rows[0].date, ...parse<ActivityData>(rows[0].data), imagePath: rows[0].img } : null;
}

// 问答草稿入库：只合并给出的字段，保留同日已导入的其余指标和截图
export async function mergeBody(userId: number, date: string, measuredAt: string, data: Partial<BodyData>) {
  const [rows] = await database().query<any[]>("SELECT data FROM body_compositions WHERE user_id = ? AND date = ?", [userId, date]);
  const merged = { ...(rows[0] ? parse<Partial<BodyData>>(rows[0].data) : {}), ...data };
  await database().query(
    "INSERT INTO body_compositions (user_id, date, measured_at, data, image_path) VALUES (?, ?, ?, ?, NULL) ON DUPLICATE KEY UPDATE measured_at = VALUES(measured_at), data = VALUES(data)",
    [userId, date, measuredAt, JSON.stringify(merged)],
  );
}

export async function upsertSleep(userId: number, date: string, data: SleepData, imagePath: string | null) {
  await database().query(
    "INSERT INTO sleeps (user_id, date, total_min, data, image_path) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE total_min = VALUES(total_min), data = VALUES(data), image_path = VALUES(image_path)",
    [userId, date, data.totalMin, JSON.stringify(data), imagePath],
  );
}

// 问答草稿入库：只改总时长等给出的字段，不清掉已导入的深睡浅睡详情和截图
export async function mergeSleep(userId: number, date: string, data: Partial<SleepData> & { totalMin: number }) {
  const [rows] = await database().query<any[]>("SELECT data FROM sleeps WHERE user_id = ? AND date = ?", [userId, date]);
  const merged = { ...(rows[0] ? parse<SleepData>(rows[0].data) : {}), ...data };
  await database().query(
    "INSERT INTO sleeps (user_id, date, total_min, data, image_path) VALUES (?, ?, ?, ?, NULL) ON DUPLICATE KEY UPDATE total_min = VALUES(total_min), data = VALUES(data)",
    [userId, date, merged.totalMin, JSON.stringify(merged)],
  );
}

export async function sleepSeries(userId: number, from: string, to: string): Promise<Array<{ date: string } & SleepData>> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data FROM sleeps WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date", [userId, from, to]);
  return rows.map((r) => ({ date: r.date, ...parse<SleepData>(r.data) }));
}

export async function activityOfDay(userId: number, date: string): Promise<ActivityData | null> {
  const [rows] = await database().query<any[]>("SELECT data FROM activities WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? parse<ActivityData>(rows[0].data) : null;
}

// 同一天分别导入步数页与心率页时字段合并，不互相覆盖
export async function mergeActivity(userId: number, date: string, data: ActivityData, imagePath: string | null) {
  const merged = { ...((await activityOfDay(userId, date)) ?? {}), ...data };
  await database().query(
    "INSERT INTO activities (user_id, date, data, image_path) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE data = VALUES(data), image_path = COALESCE(VALUES(image_path), image_path)",
    [userId, date, JSON.stringify(merged), imagePath],
  );
}

export async function activitySeries(userId: number, from: string, to: string): Promise<Array<{ date: string } & ActivityData>> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, data FROM activities WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date", [userId, from, to]);
  return rows.map((r) => ({ date: r.date, ...parse<ActivityData>(r.data) }));
}
