import { describe, expect, it } from "vitest";
import { rankFoods, type FoodRow } from "@/lib/server/foods/rank";
import { cnPortions, mergePortions } from "@/lib/server/foods/portions";
import { getFoodsByIds, searchFoods } from "@/lib/server/foods/search";
import { mapIngredient } from "@/lib/server/foods/ingredient-map";
import { database } from "@/lib/server/db";
import map from "@/foodlib/ingredient_map.json";
import { GET } from "@/app/api/foods/search/route";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { resetDb } from "./helpers/db";

const row = (r: Partial<FoodRow> & { id: string; name: string }): FoodRow => ({ source: "cn_fct6", nameZh: null, nameEn: null, kind: "food", score: 1, ...r });

describe("食物库排序", () => {
  it("「宫保鸡丁」第一条是中式菜品库那条", () => {
    const rows = [
      row({ id: "tw_fda:1", name: "宮保雞丁", nameZh: "宫保鸡丁便当", kind: "dish", score: 9 }),
      row({ id: "us_fndds:1", name: "Kung pao chicken", kind: "dish", score: 9 }),
      row({ id: "cn_dish:宫保鸡丁", name: "宫保鸡丁", nameZh: "宫保鸡丁", kind: "dish", score: 5 }),
    ];
    expect(rankFoods("宫保鸡丁", rows)[0]!.id).toBe("cn_dish:宫保鸡丁");
  });

  it("「米饭」时米饭（蒸）排在糯米饭团前；preferDish 生效", () => {
    const rows = [
      row({ id: "a", name: "糯米饭团", nameZh: "糯米饭团", score: 8 }),
      row({ id: "b", name: "米饭（蒸，代表值）", nameZh: "米饭（蒸，代表值）", score: 5 }),
      row({ id: "c", name: "炒饭", nameZh: "炒饭", kind: "dish", score: 5 }),
    ];
    expect(rankFoods("米饭", rows).map((r) => r.id)).toEqual(["b", "a", "c"]);
    expect(rankFoods("炒饭", rows, { preferDish: true })[0]!.id).toBe("c");
  });

  it("英文名能排出美国库的条目", () => {
    const rows = [
      row({ id: "x", name: "鸡肉", nameZh: "鸡肉", score: 2 }),
      row({ id: "us_fndds:2", name: "Kung pao chicken", nameEn: "Kung pao chicken", source: "us_fndds", score: 3 }),
    ];
    expect(rankFoods("Kung pao chicken", rows)[0]!.id).toBe("us_fndds:2");
  });

  it("「鸡蛋」时「鸡蛋（代表值）」排在鸡蛋饼、鸡蛋豆浆前", () => {
    const rows = [
      row({ id: "cn_fct6:111110", name: "鸡蛋（藏鸡蛋）", nameZh: "鸡蛋（藏鸡蛋）", score: 14.65 }),
      row({ id: "tw_fda:R5000201", name: "鸡蛋豆浆", nameZh: "鸡蛋豆浆", source: "tw_fda", score: 14.65 }),
      row({ id: "cn_dish:鸡蛋饼", name: "鸡蛋饼", nameZh: "鸡蛋饼", source: "cn_dish", kind: "dish", score: 14.65 }),
      row({ id: "cn_fct6:111101x", name: "鸡蛋（代表值）", nameZh: "鸡蛋（代表值）", score: 7.32 }),
    ];
    expect(rankFoods("鸡蛋", rows)[0]!.id).toBe("cn_fct6:111101x");
    expect(rankFoods("鸡蛋", rows).slice(0, 3).map((r) => r.id)).toContain("cn_fct6:111101x");
  });

  it("「番茄［西红柿］」的别名算同名，排在「西红柿炒鸡蛋」前", () => {
    const rows = [
      row({ id: "cn_dish:西红柿炒鸡蛋", name: "西红柿炒鸡蛋", nameZh: "西红柿炒鸡蛋", source: "cn_dish", kind: "dish", score: 14 }),
      row({ id: "cn_fct6:043119", name: "番茄［西红柿］", nameZh: "番茄［西红柿］", score: 5 }),
    ];
    expect(rankFoods("西红柿", rows).map((r) => r.id)).toEqual(["cn_fct6:043119", "cn_dish:西红柿炒鸡蛋"]);
  });

  it("「猪肉（代表值，fat30g）」排在「猪肉（瘦）」「猪肉脯」前", () => {
    const rows = [
      row({ id: "cn_fct6:081102", name: "猪肉（瘦）", nameZh: "猪肉（瘦）", score: 14 }),
      row({ id: "cn_fct6:081325", name: "猪肉脯", nameZh: "猪肉脯", score: 14 }),
      row({ id: "cn_fct6:081101x", name: "猪肉（代表值，fat30g）", nameZh: "猪肉（代表值，fat30g）", score: 5 }),
    ];
    expect(rankFoods("猪肉", rows).map((r) => r.id)).toEqual(["cn_fct6:081101x", "cn_fct6:081102", "cn_fct6:081325"]);
  });

  it("库里的真实数据：宫保鸡丁、米饭、椰浆饭、馒头、粥（单字）", async () => {
    expect((await searchFoods("宫保鸡丁"))[0]).toMatchObject({ id: "cn_dish:宫保鸡丁", sourceLabel: "中式菜谱计算" });
    const rice = await searchFoods("米饭");
    expect(rice[0]).toMatchObject({ id: "cn_fct6:012401x", name: "米饭（蒸，代表值）", kcal: 116 });
    expect(rice[0]!.name).not.toContain("饭团");
    expect((await searchFoods("椰浆饭")).length).toBeGreaterThan(0);
    expect((await searchFoods("馒头")).length).toBeGreaterThan(0);
    expect((await searchFoods("粥")).length).toBeGreaterThan(0);
    expect((await searchFoods("Kung pao chicken"))[0]!.source).toBe("us_fndds");
    expect((await searchFoods("鸡蛋")).slice(0, 3).map((f) => f.id)).toContain("cn_fct6:111101x");
    expect((await searchFoods("椰浆饭", { limit: 2 })).length).toBeLessThanOrEqual(2);
  });
  it("名字里一个词都不沾的结果不返回，让「没有找到」能出现", async () => {
    expect(await searchFoods("不存在的食物xyz")).toEqual([]);
    expect(await searchFoods("zzqq wwvv")).toEqual([]);
  });

  it("ingredient 模式：只留原料，常见生食材排进前 3", async () => {
    const want: [string, string][] = [
      ["土豆", "cn_fct6:021101"], ["西红柿", "cn_fct6:043119"], ["番茄", "cn_fct6:043119"], ["猪肉", "cn_fct6:081101x"],
      ["牛肉", "cn_fct6:082101x"], ["鸡蛋", "cn_fct6:111101x"], ["大白菜", "cn_fct6:045101x"],
    ];
    for (const [q, id] of want) {
      const hits = await searchFoods(q, { ingredient: true, limit: 3 });
      expect(hits.some((f) => f.kind === "dish"), `${q} 混进了成品菜`).toBe(false);
      expect(hits.slice(0, 3).map((f) => f.id), `${q} 前 3 没有原料条目`).toContain(id);
    }
  });

  it("配料叫法对照：按最长关键词命中；zero、water、带 factor 的命中后返回 null", () => {
    expect(mapIngredient("青椒")).toBe("cn_fct6:043123");
    expect(mapIngredient("生姜")).toBe("cn_fct6:047301");
    expect(mapIngredient("姜丝")).toBe("cn_fct6:047301");
    // 「鸡胸肉」同时命中「鸡」「鸡肉」，要取最长那条
    expect(mapIngredient("鸡胸肉")).toBe("cn_fct6:091112");
    expect(mapIngredient("盐")).toBeNull();
    expect(mapIngredient("清水")).toBeNull();
    expect(mapIngredient("水淀粉")).toBeNull();
    expect(mapIngredient("不存在的食物xyz")).toBeNull();
    // 汤水类配料命中的是 zero/water 规则，不能掉到「鸡」「肉」「姜」那些更短的规则上
    expect(mapIngredient("鸡汤")).toBeNull();
    expect(mapIngredient("肉汤")).toBeNull();
    expect(mapIngredient("葱姜水")).toBeNull();
    expect(mapIngredient("盐焗鸡粉")).toBeNull();
    expect(mapIngredient("高汤")).toBeNull();
    expect(mapIngredient("冰水")).toBeNull();
    // 原表就是普通食物的汤水名，保持不变
    expect(mapIngredient("排骨汤")).toBe("cn_fct6:081131");
    expect(mapIngredient("糖水")).toBe("jp_mext:03003");
    expect(mapIngredient("米汤")).toBe("cn_fct6:012001x");
  });

  it("配料对照表里的食物条目在库里都存在；青椒在 ingredient 模式下能查到原料", async () => {
    const ids = [...new Set((map.items as any[]).filter((r) => r.food !== "zero" && r.food !== "water" && !("factor" in r)).map((r) => r.food as string))];
    const [rows] = await database().query<any[]>("SELECT id FROM foods WHERE id IN (?)", [ids]);
    const found = new Set(rows.map((r) => r.id));
    expect(ids.filter((id) => !found.has(id))).toEqual([]);
    const hits = await searchFoods("青椒", { ingredient: true, limit: 3 });
    expect(hits.length).toBeGreaterThan(0);
    expect(hits.every((f) => f.kind !== "dish")).toBe(true);
    const byIds = await getFoodsByIds(["cn_fct6:043123", "cn_fct6:047301", "cn_fct6:091112"]);
    expect(byIds.map((f) => f.id)).toEqual(["cn_fct6:043123", "cn_fct6:047301", "cn_fct6:091112"]);
    expect(byIds[0]).toMatchObject({ kcal: expect.any(Number), portions: expect.any(Array) });
  });

  it("检索接口需要登录；q 过长 400", async () => {
    const fake = await startFakeToolbox({ users: { t: { userId: 1, username: "u", nickname: "u", role: "user" } } });
    expect((await GET(new Request("http://x/api/foods/search?q=米饭"))).status).toBe(401);
    const ok = new Request("http://x/api/foods/search?q=米饭", { headers: { cookie: "tb_session=t" } });
    const body = await (await GET(ok)).json();
    expect(body.foods[0].name).toBe("米饭（蒸，代表值）");
    expect(JSON.stringify(body)).not.toContain("search_text");
    const bad = new Request(`http://x/api/foods/search?q=${"a".repeat(41)}`, { headers: { cookie: "tb_session=t" } });
    expect((await GET(bad)).status).toBe(400);
    await fake.close();
  });
});

describe("中式份量", () => {
  it("米饭命中小碗/中碗/大碗", () => {
    expect(cnPortions("米饭（蒸，代表值）").map((p) => p.label)).toEqual(["小碗", "中碗", "大碗"]);
  });

  it("蛋炒饭不命中米饭那条，命中炒饭那条", () => {
    expect(cnPortions("蛋炒饭").some((p) => p.label === "小碗")).toBe(false);
    expect(cnPortions("蛋炒饭").length).toBeGreaterThan(0);
  });

  it("番茄炒蛋命中「炒」那条而不是鸡蛋那条", () => {
    const egg = cnPortions("鸡蛋");
    const r = cnPortions("番茄炒蛋");
    expect(r.length).toBeGreaterThan(0);
    expect(r).not.toEqual(egg);
  });

  it("mergePortions：库条目在前、中式在后，按克数去重，最多 4 个", () => {
    const m = mergePortions([{ label: "1 cup", grams: 100 }, { label: "半碗", grams: 80 }], "米饭");
    expect(m).toEqual([{ label: "1 cup", grams: 100 }, { label: "半碗", grams: 80 }, { label: "中碗", grams: 150 }, { label: "大碗", grams: 220 }]);
  });
});

describe("食物语义搜索兜底", () => {
  const vec = (a: number[]) => Buffer.from(new Float32Array(a).buffer);
  const seed = async () => {
    await database().query("DELETE FROM food_embeddings");
    await database().query("INSERT INTO food_embeddings (food_id, vec) VALUES ?", [[
      ["cn_fct6:063910", vec([1, 0, 0, 0])],   // 草莓［洋莓，凤阳草莓］
      ["cn_fct6:011101", vec([0, 1, 0, 0])],
    ]]);
  };

  it("关键词无结果时按向量余弦召回；低于阈值不返回", async () => {
    await resetDb();
    await seed();
    const fake = await startFakeToolbox({
      users: { t: { userId: 1, username: "u", nickname: "u", role: "user" } },
      embed: (body) => [body.inputs[0].text === "士多啤梨" ? [0.95, 0.1, 0, 0] : [0, 0, 1, 0]],
    });
    const q = (s: string) => new Request(`http://x/api/foods/search?q=${encodeURIComponent(s)}`, { headers: { cookie: "tb_session=t" } });
    const hit = await (await GET(q("士多啤梨"))).json();
    expect(hit.foods.length).toBeGreaterThan(0);
    expect(hit.foods[0].id).toBe("cn_fct6:063910");
    expect((await (await GET(q("完全不相关"))).json()).foods).toEqual([]);
    await fake.close();
    await database().query("DELETE FROM food_embeddings");
  });

  it("关键词有结果时不调向量；向量服务挂了不影响空结果返回", async () => {
    await resetDb();
    await seed();
    const fake = await startFakeToolbox({
      users: { t: { userId: 1, username: "u", nickname: "u", role: "user" } },
      embed: () => ({ status: 502, code: "AI_UNAVAILABLE" }),
    });
    const q = (s: string) => new Request(`http://x/api/foods/search?q=${encodeURIComponent(s)}`, { headers: { cookie: "tb_session=t" } });
    const kw = await (await GET(q("米饭"))).json();
    expect(kw.foods.length).toBeGreaterThan(0);
    expect(fake.calls.filter((c) => c.path === "/api/internal/ai/embed")).toHaveLength(0);
    expect((await (await GET(q("士多啤梨"))).json()).foods).toEqual([]);
    await fake.close();
    await database().query("DELETE FROM food_embeddings");
  });
});
