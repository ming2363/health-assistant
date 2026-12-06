import { database } from "@/lib/server/db";

const TABLES = ["profiles", "goals", "weights", "water_logs", "dishes", "dish_images", "meals", "meal_items", "body_compositions", "sleeps", "activities", "advice_cache", "ask_drafts", "chat_sessions", "chat_messages", "manual_metrics", "workouts", "shares", "recipe_cache", "weekly_reports", "checkup_items", "checkup_pages", "checkups", "food_embeddings"];

export async function resetDb() {
  for (const t of TABLES) await database().query(`DELETE FROM ${t}`);
}
