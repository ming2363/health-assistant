import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { cosine, topMatches } from "@/lib/server/recognize/cosine";
import { addDishImage, createDish, embeddingPool, listDishes, upsertAutoDish } from "@/lib/server/repo/dishes";
import { POST as createDishApi } from "@/app/api/dishes/route";
import { database } from "@/lib/server/db";

describe("余弦相似度", () => {
  it("计算与取前 K", () => {
    expect(cosine([1, 0], [1, 0])).toBeCloseTo(1);
    expect(cosine([1, 0], [0, 1])).toBeCloseTo(0);
    const pool = [{ dishId: 1, vector: [1, 0] }, { dishId: 1, vector: [0.9, 0.1] }, { dishId: 2, vector: [0.8, 0.6] }, { dishId: 3, vector: [0, 1] }];
    expect(topMatches([1, 0], pool, 3, 0.75).map((m) => m.dishId)).toEqual([1, 2]);
  });
});

describe("我的菜品", () => {
  const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
  let close: () => Promise<void>;
  beforeEach(async () => { await resetDb(); close = (await startFakeToolbox({ users: { t: ME }, embed: () => [[0.1, 0.2, 0.3]] })).close; });
  afterEach(() => close());

  it("自动沉淀同名更新、不重复", async () => {
    await upsertAutoDish(7, { name: "牛肉面", grams: 450, kcalPer100g: 110, proteinPer100g: 5.2, carbPer100g: 15.1, fatPer100g: 3 });
    await upsertAutoDish(7, { name: "牛肉面", grams: 300, kcalPer100g: 105, proteinPer100g: 5, carbPer100g: 15, fatPer100g: 3 });
    const d = await listDishes(7);
    expect(d).toHaveLength(1);
    expect(d[0]).toMatchObject({ name: "牛肉面", portionGrams: 300, kcalPer100g: 105, source: "auto" });
  });

  it("参考图最多 10 张，超出删最早的", async () => {
    const id = await createDish(7, { name: "小米粥", portionGrams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "photo" });
    for (let i = 0; i < 11; i++) await addDishImage(7, id, `7/2026/11/${i}.jpg`, [i, 1]);
    const [rows] = await database().query<any[]>("SELECT image_path FROM dish_images WHERE dish_id = ? ORDER BY id", [id]);
    expect(rows).toHaveLength(10);
    expect(rows[0].image_path).toBe("7/2026/11/1.jpg");
    expect((await embeddingPool(7)).length).toBe(10);
    expect(await embeddingPool(8)).toEqual([]);
  });

  it("拍照建库：保存图片并写入向量", async () => {
    const form = new FormData();
    for (const [k, v] of Object.entries({ name: "番茄炒蛋", portionGrams: "200", kcalPer100g: "118", proteinPer100g: "6.2", carbPer100g: "5.4", fatPer100g: "8.1" })) form.set(k, v);
    form.append("photos", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }), "a.jpg");
    const res = await createDishApi(new Request("http://x/health/api/dishes", { method: "POST", headers: { cookie: "tb_session=t" }, body: form }));
    expect(res.status).toBe(201);
    const pool = await embeddingPool(7);
    expect(pool[0]!.vector).toEqual([0.1, 0.2, 0.3]);
  });
});
