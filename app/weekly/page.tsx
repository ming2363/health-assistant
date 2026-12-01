import { pageUser } from "@/lib/server/auth";
import { WeeklyClient } from "./WeeklyClient";

export default async function WeeklyPage() {
  await pageUser("/weekly");
  return <WeeklyClient />;
}
