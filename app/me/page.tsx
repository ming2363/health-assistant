import { redirect } from "next/navigation";
import { pageUser } from "@/lib/server/auth";
import { listDishes } from "@/lib/server/repo/dishes";
import { recordedDays } from "@/lib/server/repo/meals";
import { loadToday } from "@/lib/server/today";
import { today } from "@/lib/server/time";
import { Shell } from "@/components/Shell";
import { MeClient } from "./MeClient";

export default async function MePage() {
  const me = await pageUser("/me");
  // 热量预算与今日页用同一份服务端计算结果
  const [t, dishes, days] = await Promise.all([loadToday(me.userId), listDishes(me.userId), recordedDays(me.userId)]);
  const { profile, budget, goal } = t;
  if (!profile || !budget || !goal) redirect("/onboarding");
  return (
    <Shell active="me" title="我的">
      <MeClient nickname={me.nickname} today={today()} profile={profile} budget={budget} goal={goal} weight={t.currentWeight?.kg ?? null} dishCount={dishes.length} days={days} />
    </Shell>
  );
}
