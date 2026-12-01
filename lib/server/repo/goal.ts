import { database } from "../db";

export type Goal = { startDate: string; startWeight: number; targetWeight: number; planDays: number };

export async function getGoal(userId: number): Promise<Goal | null> {
  const [rows] = await database().query<any[]>("SELECT DATE_FORMAT(start_date, '%Y-%m-%d') AS d, start_weight, target_weight, plan_days FROM goals WHERE user_id = ?", [userId]);
  const r = rows[0];
  return r ? { startDate: r.d, startWeight: Number(r.start_weight), targetWeight: Number(r.target_weight), planDays: r.plan_days } : null;
}

export async function saveGoal(userId: number, g: Goal) {
  await database().query(
    `INSERT INTO goals (user_id, start_date, start_weight, target_weight, plan_days) VALUES (?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE start_date = VALUES(start_date), start_weight = VALUES(start_weight), target_weight = VALUES(target_weight), plan_days = VALUES(plan_days)`,
    [userId, g.startDate, g.startWeight, g.targetWeight, g.planDays],
  );
}
