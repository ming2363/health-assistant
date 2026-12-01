import { database } from "../db";

export async function getWeekly(userId: number, start: string) {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(generated_on, '%Y-%m-%d') AS g, stats, notes FROM weekly_reports WHERE user_id = ? AND week_start = ?", [userId, start]);
  const p = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v);
  return rows[0] ? { generatedOn: rows[0].g as string, stats: p(rows[0].stats), notes: p(rows[0].notes) } : null;
}

export async function saveWeekly(userId: number, start: string, generatedOn: string, stats: unknown, notes: unknown) {
  await database().query(
    "INSERT INTO weekly_reports (user_id, week_start, generated_on, stats, notes) VALUES (?, ?, ?, ?, ?) ON DUPLICATE KEY UPDATE generated_on = VALUES(generated_on), stats = VALUES(stats), notes = VALUES(notes)",
    [userId, start, generatedOn, JSON.stringify(stats), JSON.stringify(notes)],
  );
}
