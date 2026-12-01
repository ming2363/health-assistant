import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { GET } from "@/app/api/widget/today/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const req = () => new Request("http://x/api/widget/today", { headers: { cookie: "tb_session=t" } });

describe("首页摘要卡", () => {
  let f: Awaited<ReturnType<typeof startFakeToolbox>>;
  beforeEach(async () => { await resetDb(); f = await startFakeToolbox({ users: { t: ME } }); });
  afterEach(() => f.close());

  it("没有档案时链接到建档页，items 为空并带 empty 文案", async () => {
    const b = await (await GET(req())).json();
    expect(b).toMatchObject({ title: "今日健康", link: "/health/onboarding", items: [], empty: "还没有健康档案" });
  });

  it("有档案时链接到首页并带摘要", async () => {
    await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
    await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
    await upsertWeight(7, "2026-11-28", 75.6);
    const b = await (await GET(req())).json();
    expect(b.link).toBe("/health");
    expect(b.empty).toBeUndefined();
    expect(b.items.length).toBeGreaterThan(0);
  });
});
