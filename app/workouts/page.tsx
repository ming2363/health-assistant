import { pageUser } from "@/lib/server/auth";
import { WorkoutsClient } from "./WorkoutsClient";

export default async function WorkoutsPage() {
  await pageUser("/workouts");
  return <WorkoutsClient />;
}
