import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { createSavedMeal } from "@/lib/server/repo/meals";
import { addDays, today } from "@/lib/server/time";
import { GET } from "@/app/api/meals/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const item = { name: "米饭", grams: 150, kcalPer100g: 116, proteinPer100g: 2.6, carbPer100g: 25.9, fatPer100g: 0.3, source: "ai" as const, dishId: null, edited: false, pickedFromLibrary: false };
const shift = (n: number) => today(addDays(new Date(`${today()}T12:00:00+08:00`), n));
const req = (q: string) => new Request(`http://x/api/meals?${q}`, { headers: { cookie: "tb_session=t" } });

describe("GET /api/meals 翻页", () => {
  let f: Awaited<ReturnType<typeof startFakeToolbox>>;
  beforeEach(async () => { await resetDb(); f = await startFakeToolbox({ users: { t: ME } }); });
  afterEach(() => f.close());

  it("13 天前和 40 天前各一条：from = today−13 时 olderDate 等于 40 天前那天", async () => {
    await createSavedMeal(7, { date: shift(-13), mealType: "lunch", items: [item] });
    await createSavedMeal(7, { date: shift(-40), mealType: "lunch", items: [item] });
    const b = await (await GET(req(`from=${shift(-13)}&to=${today()}`))).json();
    expect(b.meals).toHaveLength(1);
    expect(b.olderDate).toBe(shift(-40));
  });

  it("只有 13 天前一条时 olderDate 为 null", async () => {
    await createSavedMeal(7, { date: shift(-13), mealType: "lunch", items: [item] });
    const b = await (await GET(req(`from=${shift(-13)}&to=${today()}`))).json();
    expect(b.olderDate).toBeNull();
  });

  it("40 天前和 45 天前各一条：from = today−13 时返回 40 天前那天", async () => {
    await createSavedMeal(7, { date: shift(-40), mealType: "lunch", items: [item] });
    await createSavedMeal(7, { date: shift(-45), mealType: "lunch", items: [item] });
    const b = await (await GET(req(`from=${shift(-13)}&to=${today()}`))).json();
    expect(b.olderDate).toBe(shift(-40));
  });

  it("不带 from 时不返回 olderDate", async () => {
    const b = await (await GET(req(`to=${today()}`))).json();
    expect("olderDate" in b).toBe(false);
  });
});
