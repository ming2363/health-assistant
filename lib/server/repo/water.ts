import type { ResultSetHeader } from "mysql2";
import { database } from "../db";

export async function addWater(userId: number, date: string, ml: number): Promise<number> {
  const [r] = await database().query<ResultSetHeader>("INSERT INTO water_logs (user_id, date, ml) VALUES (?, ?, ?)", [userId, date, ml]);
  return r.insertId;
}

export async function deleteWater(userId: number, id: number): Promise<boolean> {
  const [r] = await database().query<ResultSetHeader>("DELETE FROM water_logs WHERE id = ? AND user_id = ?", [id, userId]);
  return r.affectedRows > 0;
}

export async function waterOfDay(userId: number, date: string) {
  const [rows] = await database().query<any[]>("SELECT id, ml, DATE_FORMAT(created_at, '%H:%i') AS time FROM water_logs WHERE user_id = ? AND date = ? ORDER BY id DESC", [userId, date]);
  return { total: rows.reduce((s, r) => s + r.ml, 0), logs: rows.map((r) => ({ id: r.id, ml: r.ml, time: r.time })) };
}
