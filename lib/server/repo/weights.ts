import { database } from "../db";

export async function upsertWeight(userId: number, date: string, kg: number, source: "manual" | "import" = "manual") {
  await database().query(
    "INSERT INTO weights (user_id, date, weight_kg, source) VALUES (?, ?, ?, ?) ON DUPLICATE KEY UPDATE weight_kg = VALUES(weight_kg), source = VALUES(source)",
    [userId, date, kg, source],
  );
}

export async function latestWeight(userId: number): Promise<{ date: string; kg: number } | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, weight_kg FROM weights WHERE user_id = ? ORDER BY date DESC LIMIT 1", [userId]);
  return rows[0] ? { date: rows[0].date, kg: Number(rows[0].weight_kg) } : null;
}

export async function weightSeries(userId: number, from: string, to: string) {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(date, '%Y-%m-%d') AS date, weight_kg FROM weights WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date", [userId, from, to]);
  return rows.map((r) => ({ date: r.date as string, kg: Number(r.weight_kg) }));
}
