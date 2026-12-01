import { database } from "../db";

export type AdviceItem = { title: string; detail: string };

export async function getAdvice(userId: number, date: string) {
  const [rows] = await database().query<any[]>("SELECT content, DATE_FORMAT(generated_at, '%Y-%m-%d %H:%i') AS at FROM advice_cache WHERE user_id = ? AND date = ?", [userId, date]);
  return rows[0] ? { items: (typeof rows[0].content === "string" ? JSON.parse(rows[0].content) : rows[0].content) as AdviceItem[], generatedAt: rows[0].at as string } : null;
}

export async function saveAdvice(userId: number, date: string, items: AdviceItem[]) {
  await database().query("INSERT INTO advice_cache (user_id, date, content) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE content = VALUES(content), generated_at = CURRENT_TIMESTAMP", [userId, date, JSON.stringify(items)]);
}
