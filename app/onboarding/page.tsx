import { pageUser } from "@/lib/server/auth";
import { getProfile } from "@/lib/server/repo/profile";
import { getGoal } from "@/lib/server/repo/goal";
import { latestWeight } from "@/lib/server/repo/weights";
import { today } from "@/lib/server/time";
import { Shell } from "@/components/Shell";
import { Wizard } from "./Wizard";

export default async function OnboardingPage() {
  const me = await pageUser("/onboarding");
  const [profile, goal, weight] = await Promise.all([getProfile(me.userId), getGoal(me.userId), latestWeight(me.userId)]);
  return (
    <Shell active="me" title="健康档案" back={profile && goal ? { href: "/me", label: "我的" } : { href: "/", label: "百宝箱" }}>
      <Wizard today={today()} initial={{ profile, goal, weight: weight?.kg ?? null }} />
    </Shell>
  );
}
