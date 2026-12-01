import { database } from "../db";
import type { Sex } from "@/lib/calc/budget";

export type Profile = { sex: Sex; birthday: string; heightCm: number; activity: number; kcalOverride: number | null; waterOverride: number | null };

export async function getProfile(userId: number): Promise<Profile | null> {
  const [rows] = await database().query<any[]>("SELECT sex, DATE_FORMAT(birthday, '%Y-%m-%d') AS birthday, height_cm, activity_level, kcal_budget_override, water_goal_override FROM profiles WHERE user_id = ?", [userId]);
  const r = rows[0];
  return r ? { sex: r.sex, birthday: r.birthday, heightCm: Number(r.height_cm), activity: Number(r.activity_level), kcalOverride: r.kcal_budget_override, waterOverride: r.water_goal_override } : null;
}

export async function saveProfile(userId: number, p: Profile) {
  await database().query(
    `INSERT INTO profiles (user_id, sex, birthday, height_cm, activity_level, kcal_budget_override, water_goal_override) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON DUPLICATE KEY UPDATE sex = VALUES(sex), birthday = VALUES(birthday), height_cm = VALUES(height_cm), activity_level = VALUES(activity_level),
       kcal_budget_override = VALUES(kcal_budget_override), water_goal_override = VALUES(water_goal_override)`,
    [userId, p.sex, p.birthday, p.heightCm, p.activity, p.kcalOverride, p.waterOverride],
  );
}
