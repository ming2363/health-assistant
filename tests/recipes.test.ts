import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { listDishes } from "@/lib/server/repo/dishes";
import { nextMealType } from "@/lib/server/recipes";
import type { MealType } from "@/lib/calc/meal-type";
import { GET, POST } from "@/app/api/recipes/route";
import { POST as use } from "@/app/api/recipes/use/route";
import { mealsOfDay } from "@/lib/server/repo/meals";
import { today } from "@/lib/server/time";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const OUT = { recipes: [
  { name: "番茄牛腩 + 半碗杂粮饭", kcal: 472, proteinG: 34, carbG: 48, fatG: 15, note: "你上周做过 2 次", ingredients: "牛腩 150g、番茄 2 个、杂粮饭 90g", steps: ["牛腩焯水", "加番茄炖 60 分钟"], items: [{ name: "番茄牛腩", grams: 250, kcalPer100g: 147, proteinPer100g: 12, carbPer100g: 4, fatPer100g: 6 }, { name: "杂粮饭", grams: 90, kcalPer100g: 116, proteinPer100g: 2.8, carbPer100g: 24.5, fatPer100g: 0.6 }] },
  { name: "清蒸鲈鱼 + 蒜蓉菠菜", kcal: 300, proteinG: 38, carbG: 8, fatG: 10, note: "高蛋白", ingredients: "鲈鱼 300g、菠菜 200g", steps: ["鲈鱼蒸 8 分钟"], items: [{ name: "清蒸鲈鱼", grams: 200, kcalPer100g: 105, proteinPer100g: 18.6, carbPer100g: 0, fatPer100g: 3.4 }, { name: "蒜蓉菠菜", grams: 200, kcalPer100g: 45, proteinPer100g: 2.6, carbPer100g: 4.5, fatPer100g: 1.8 }] },
] };
let f: Awaited<ReturnType<typeof startFakeToolbox>>;
const req = (m: string, url = "http://x/api/recipes?meal=dinner", body?: unknown) => new Request(url, { method: m, headers: { cookie: "tb_session=t", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

beforeEach(async () => {
  await resetDb();
  f = await startFakeToolbox({ users: { t: ME }, chat: () => ({ content: JSON.stringify(OUT) }) });
  await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
  await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
  await upsertWeight(7, today(), 75.6);
});
afterEach(() => f.close());

describe("食谱推荐", () => {
  // 只推荐正餐；早餐 10 点、午餐 14 点、晚餐 20 点截止，取第一个截止时间还没过且今天没记的正餐，否则推荐明天早餐
  it.each<[number, MealType[], MealType, boolean]>([
    [8, [], "breakfast", false],
    [9, ["breakfast"], "lunch", false],
    [12, ["lunch"], "dinner", false],
    [16, [], "dinner", false],
    [18, ["breakfast", "lunch"], "dinner", false],
    [20, [], "breakfast", true],
    [12, ["lunch", "dinner"], "breakfast", true],
    [22, [], "breakfast", true],
  ])("%i 点已记 %j → %s（明天：%s）", (h, rec, m, tomorrow) => expect(nextMealType(h, new Set(rec))).toEqual({ mealType: m, tomorrow }));

  it("当天同餐次只生成一次，刷新时重新生成", async () => {
    const body = await (await GET(req("GET"))).json();
    expect(body.recipes.map((r: any) => r.id)).toEqual(["r1", "r2"]);
    await GET(req("GET"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(1);
    await POST(req("POST"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(2);
  });

  it("记为晚餐写入一条已保存的餐食", async () => {
    await GET(req("GET"));
    const res = await use(req("POST", "http://x/api/recipes/use", { date: today(), mealType: "dinner", recipeId: "r1" }));
    expect(res.status).toBe(201);
    const meals = await mealsOfDay(7, today());
    expect(meals[0]!.items.map((i) => i.name)).toEqual(["番茄牛腩", "杂粮饭"]);
    expect(await listDishes(7)).toHaveLength(0);
  });
});
