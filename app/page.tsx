import { redirect } from "next/navigation";
import { pageUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { getProfile } from "@/lib/server/repo/profile";
import { TodayClient } from "./TodayClient";
import "./today.css";

export default async function TodayPage() {
  const me = await pageUser("/");
  const t = await loadToday(me.userId);
  if (!t.hasProfile) redirect("/onboarding");
  const profile = (await getProfile(me.userId))!;
  return <TodayClient nickname={me.nickname} initial={t} profile={profile} />;
}
