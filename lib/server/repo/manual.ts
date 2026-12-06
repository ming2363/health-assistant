import type { ResultSetHeader } from "mysql2";
import { database } from "../db";
import type { WorkoutDetail } from "../workout-detail";

export type ManualType = "bp" | "glucose" | "waist";
export type ManualRow = { id: number; type: ManualType; measuredAt: string; v1: number; v2: number | null; context: string | null };
export type Workout = { id: number; date: string; kind: string; minutes: number; kcal: number; detail?: WorkoutDetail | null };

export async function addManual(userId: number, r: Omit<ManualRow, "id">): Promise<number> {
  const [x] = await database().query<ResultSetHeader>("INSERT INTO manual_metrics (user_id, type, measured_at, v1, v2, context) VALUES (?, ?, ?, ?, ?, ?)", [userId, r.type, r.measuredAt, r.v1, r.v2, r.context]);
  return x.insertId;
}

export async function deleteManual(userId: number, id: number): Promise<boolean> {
  const [x] = await database().query<ResultSetHeader>("DELETE FROM manual_metrics WHERE id = ? AND user_id = ?", [id, userId]);
  return x.affectedRows > 0;
}

export async function manualBetween(userId: number, from: string, to: string): Promise<ManualRow[]> {
  const [rows] = await database().query<any[]>(
    "SELECT id, type, DATE_FORMAT(measured_at, '%Y-%m-%d %H:%i') AS m, v1, v2, context FROM manual_metrics WHERE user_id = ? AND measured_at >= ? AND measured_at < DATE_ADD(?, INTERVAL 1 DAY) ORDER BY measured_at",
    [userId, from, to],
  );
  return rows.map((r) => ({ id: r.id, type: r.type, measuredAt: r.m, v1: Number(r.v1), v2: r.v2 == null ? null : Number(r.v2), context: r.context }));
}

export async function addWorkout(userId: number, w: Omit<Workout, "id">): Promise<number> {
  const [x] = await database().query<ResultSetHeader>("INSERT INTO workouts (user_id, date, kind, minutes, kcal, detail) VALUES (?, ?, ?, ?, ?, ?)", [userId, w.date, w.kind, w.minutes, w.kcal, w.detail ? JSON.stringify(w.detail) : null]);
  return x.insertId;
}

export async function updateWorkout(userId: number, id: number, w: Omit<Workout, "id">): Promise<boolean> {
  const [x] = await database().query<ResultSetHeader>("UPDATE workouts SET date = ?, kind = ?, minutes = ?, kcal = ?, detail = ? WHERE id = ? AND user_id = ?", [w.date, w.kind, w.minutes, w.kcal, w.detail ? JSON.stringify(w.detail) : null, id, userId]);
  return x.affectedRows > 0;
}

export async function deleteWorkout(userId: number, id: number): Promise<boolean> {
  const [x] = await database().query<ResultSetHeader>("DELETE FROM workouts WHERE id = ? AND user_id = ?", [id, userId]);
  return x.affectedRows > 0;
}

export async function workoutsBetween(userId: number, from: string, to: string): Promise<Workout[]> {
  const [rows] = await database().query<any[]>("SELECT id, DATE_FORMAT(date, '%Y-%m-%d') AS date, kind, minutes, kcal, detail FROM workouts WHERE user_id = ? AND date BETWEEN ? AND ? ORDER BY date, id", [userId, from, to]);
  return rows.map((r) => ({ id: r.id, date: r.date, kind: r.kind, minutes: r.minutes, kcal: r.kcal, detail: r.detail ?? null }));
}

export async function workoutKcalOfDay(userId: number, date: string): Promise<number> {
  const [rows] = await database().query<any[]>("SELECT COALESCE(SUM(kcal), 0) AS k FROM workouts WHERE user_id = ? AND date = ?", [userId, date]);
  return Number(rows[0].k);
}
