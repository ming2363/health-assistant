import { pageUser } from "@/lib/server/auth";
import { today } from "@/lib/server/time";
import { Shell } from "@/components/Shell";
import { MealClient } from "./MealClient";

export default async function MealPage({ searchParams }: { searchParams: Promise<{ mode?: string; meal?: string; date?: string; id?: string }> }) {
  await pageUser("/meal");
  const sp = await searchParams;
  return (
    <Shell active="food" title="记一餐" back={{ href: "/", label: "今日" }}>
      <MealClient today={today()} initialMode={sp.mode} initialMeal={sp.meal} initialDate={sp.date} initialId={/^\d+$/.test(sp.id ?? "") ? sp.id : undefined} />
    </Shell>
  );
}
