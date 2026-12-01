import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { addDishImage, createDish } from "@/lib/server/repo/dishes";
import { saveImage } from "@/lib/server/storage";
import { database } from "@/lib/server/db";
import { MARK, createSplitter } from "@/lib/server/recognize/split";
import { fixPer100, fixGrams } from "@/lib/server/recognize/fix";
import { composePer100 } from "@/lib/server/recognize/compose";
import { applyChoices, type DraftItem } from "@/lib/server/recognize/choose";
import * as foodsSearch from "@/lib/server/foods/search";
import { searchFoods } from "@/lib/server/foods/search";
import { POST as recognize } from "@/app/api/meals/recognize/route";
import { GET as events } from "@/app/api/meals/[id]/events/route";
import { GET as getMeal } from "@/app/api/meals/[id]/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const OTHER = { userId: 8, username: "o", nickname: "O", role: "user" as const };
const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
// searchFoods 包一层记录调用参数，默认走原实现
vi.mock("@/lib/server/foods/search", async (orig) => { const m = await orig<typeof import("@/lib/server/foods/search")>(); return { ...m, searchFoods: vi.fn(m.searchFoods) }; });
let fake: Awaited<ReturnType<typeof startFakeToolbox>>;
afterEach(async () => { await fake?.close(); vi.mocked(foodsSearch.searchFoods).mockClear(); });
beforeEach(resetDb);

const R1 = { items: [
  { name: "米饭", kind: "food", grams: 150, gramsBasis: "约一碗", kcalPer100g: 116, proteinPer100g: 2.6, carbPer100g: 25.9, fatPer100g: 0.3, confidence: 0.9, dishId: null },
  { name: "番茄炒蛋", nameEn: "Stir-fried tomato and egg", kind: "dish", grams: 220, ingredients: [{ name: "番茄", grams: 140 }, { name: "鸡蛋", grams: 70 }, { name: "花生油", grams: 10 }], kcalPer100g: 95, proteinPer100g: 4.6, carbPer100g: 4.5, fatPer100g: 6.8, confidence: 0.8 },
] };
const r1Text = `看到一碗白米饭和一盘番茄炒蛋。\n${MARK}\n${JSON.stringify(R1)}`;
const R2 = { items: [{ index: 0, use: "food", foodId: "cn_fct6:012401x" }, { index: 1, use: "compose", parts: [{ foodId: "cn_fct6:043119", grams: 140 }, { foodId: "cn_fct6:111101x", grams: 70 }, { foodId: "cn_fct6:192007", grams: 10 }] }] };
const isRound2 = (body: any) => JSON.stringify(body.messages).includes("请为每种食物选定数据来源");
const isFix = (body: any) => !body.stream && !isRound2(body) && JSON.stringify(body.messages).includes("你是营养师");
// 把标记拆在两块里发，测切分
const chunks = (text: string) => { const i = text.indexOf("<<<JS"); return [text.slice(0, i + 5), text.slice(i + 5)].map((c) => JSON.stringify({ choices: [{ delta: { content: c } }] })); };

async function form(photos = 0, text = "一碗米饭") {
  const f = new FormData();
  f.set("date", "2026-11-28"); f.set("mealType", "dinner"); f.set("text", text);
  for (let i = 0; i < photos; i++) f.append("photos", jpg(), `p${i}.jpg`);
  return f;
}
const post = (f: FormData, tok = "t") => recognize(new Request("http://x", { method: "POST", headers: { cookie: `tb_session=${tok}` }, body: f }));
const sse = (text: string) => text.split("\n\n").filter(Boolean).map((b) => { const l = b.split("\n"); return { event: l[0]!.slice(7), data: JSON.parse(l[1]!.slice(5)) }; });
const mealRow = async (id: number) => (await database().query<any[]>("SELECT status, fail_reason, recognize_log FROM meals WHERE id = ?", [id]))[0][0];

describe("流式切分", () => {
  it("标记完整在一块里", () => {
    const s = createSplitter();
    expect(s.push(`看图。${MARK}{"items":[]}`)).toBe("看图。");
    expect(s.end()).toEqual({ thought: "看图。", json: '{"items":[]}' });
  });
  it("标记拆在两块之间", () => {
    const s = createSplitter();
    expect(s.push("看图。<<<JS")).toBe("看图。");
    expect(s.push("ON>>>{\"items\"")).toBe("");
    expect(s.end()).toEqual({ thought: "看图。", json: '{"items"' });
  });
  it("没有标记直接写 JSON", () => {
    const s = createSplitter();
    expect(s.push('看到了。{"items":[]}')).toBe("看到了。");
    expect(s.end().json).toBe('{"items":[]}');
  });
  it("标记后面没有内容", () => {
    const s = createSplitter();
    expect(s.push(`看图。${MARK}`)).toBe("看图。");
    expect(s.end()).toEqual({ thought: "看图。", json: "" });
  });
});

describe("数值修正", () => {
  it("越界截断、三者和超 100 按比例缩", () => {
    expect(fixPer100({ kcal: 5000, protein: 60, carb: 60, fat: 60 }, "food")).toEqual({ kcal: 900, protein: 33.3, carb: 33.3, fat: 33.3 });
    expect(fixPer100({ kcal: -5, protein: "x", carb: null, fat: undefined } as any, "food")).toEqual({ kcal: 0, protein: 0, carb: 0, fat: 0 });
  });
  it("model 来源热量与营养素对不上时按宏量重算；food 来源不动", () => {
    expect(fixPer100({ kcal: 300, protein: 10, carb: 10, fat: 10 }, "model")).toEqual({ kcal: 170, protein: 10, carb: 10, fat: 10 });
    expect(fixPer100({ kcal: 300, protein: 10, carb: 10, fat: 10 }, "food").kcal).toBe(300);
  });
  it("fixGrams：取整、限 1–3000、缺省用第一个份量", () => {
    expect(fixGrams(150.6, [{ grams: 100 }])).toBe(151);
    expect(fixGrams(9999, [])).toBe(3000);
    expect(fixGrams(undefined, [{ grams: 120 }])).toBe(120);
    expect(fixGrams("abc", [])).toBe(100);
  });
  it("composePer100：番茄 140 g + 鸡蛋 70 g + 花生油 10 g 用库里真实值", async () => {
    const [rows] = await database().query<any[]>("SELECT id, kcal, protein, carb, fat FROM foods WHERE id IN ('cn_fct6:043119','cn_fct6:111101x','cn_fct6:192007')");
    const f = Object.fromEntries(rows.map((r) => [r.id, r]));
    const per = (r: any) => ({ kcal: Number(r.kcal), protein: Number(r.protein), carb: Number(r.carb), fat: Number(r.fat) });
    const out = composePer100([{ grams: 140, per100: per(f["cn_fct6:043119"]) }, { grams: 70, per100: per(f["cn_fct6:111101x"]) }, { grams: 10, per100: per(f["cn_fct6:192007"]) }])!;
    // 手算：番茄 140g + 鸡蛋 70g + 油 10g，合计 220g
    const manual = (k: "kcal" | "protein" | "carb" | "fat") => Math.round((Number(f["cn_fct6:043119"][k]) * 140 + Number(f["cn_fct6:111101x"][k]) * 70 + Number(f["cn_fct6:192007"][k]) * 10) / 220 * 10) / 10;
    expect(out).toEqual({ kcal: manual("kcal"), protein: manual("protein"), carb: manual("carb"), fat: manual("fat") });
    expect(composePer100([])).toBeNull();
  });
});

describe("第 2 轮选择", () => {
  const item = (i: number): DraftItem => ({ name: `菜${i}`, grams: 100, kcalPer100g: 100, proteinPer100g: 5, carbPer100g: 10, fatPer100g: 5, source: "ai", dishId: null, foodId: null, basis: "model", basisLabel: "估算", gramsBasis: null, portions: [], ingredients: [], confidence: 0.5 });
  it("候选外的 foodId 退回 model", () => {
    const rice = { id: "cn_fct6:012401x", source: "cn_fct6", sourceLabel: "中国食物成分表", name: "米饭", nameZh: "米饭", nameEn: null, kind: "food" as const, kcal: 116, protein: 2.6, fat: 0.3, carb: 25.9, portions: [], recipe: null };
    const r = applyChoices([item(0), item(1)], [{ foods: [rice], ingredientFoods: [], dishes: [] }, { foods: [], ingredientFoods: [rice], dishes: [] }], { items: [{ index: 0, use: "food", foodId: "cn_fct6:9999" }, { index: 1, use: "compose", parts: [{ foodId: "cn_fct6:012401x", grams: 100 }] }] });
    expect(r[0]).toMatchObject({ basis: "model", basisLabel: "估算", foodId: null });
    expect(r[1]).toMatchObject({ basis: "compose", basisLabel: "按配料计算", kcalPer100g: 116 });
    expect(r[1]).not.toHaveProperty("kcal");
    expect(r[1]).not.toHaveProperty("protein");
  });
  it("compose 部分 part 无效时只用有效的；全部无效退回 model", async () => {
    const hits = await searchFoods("番茄");
    const tomato = hits[0]!, egg = (await searchFoods("鸡蛋"))[0]!;
    const r = applyChoices([item(0), item(1)], [{ foods: [], ingredientFoods: [tomato, egg], dishes: [] }, { foods: [], ingredientFoods: [tomato, egg], dishes: [] }],
      { items: [{ index: 0, use: "compose", parts: [{ foodId: tomato.id, grams: 140 }, { foodId: "nope", grams: 70 }] }, { index: 1, use: "compose", parts: [{ foodId: "nope", grams: 70 }] }] });
    expect(r[0]).toMatchObject({ basis: "compose", ingredients: [{ name: tomato.nameZh, grams: 140 }] });
    expect(r[0]!.kcalPer100g).toBe(tomato.kcal);
    expect(r[1]).toMatchObject({ basis: "model", kcalPer100g: 100 });
  });
  it("use=search 先标记，由 pipeline 决定是否联网", () => {
    const r = applyChoices([item(0)], [{ foods: [], ingredientFoods: [], dishes: [] }], { items: [{ index: 0, use: "search" }] });
    expect(r[0]).toMatchObject({ basis: "model", pendingSearch: true });
  });
});

describe("识别流程", () => {
  it("配料「青椒」「生姜」靠对照表命中原料条目，排在候选第一条", async () => {
    const r1m = { items: [{ name: "青椒肉丝", kind: "dish", grams: 200, ingredients: [{ name: "青椒", grams: 120 }, { name: "生姜", grams: 5 }, { name: "猪肉", grams: 80 }], kcalPer100g: 160, proteinPer100g: 10, carbPer100g: 4, fatPer100g: 11, confidence: 0.8, dishId: null }] };
    const text = `看到一盘青椒肉丝。\n${MARK}\n${JSON.stringify(r1m)}`;
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "ROUTE_NOT_CONFIGURED" }), stream: () => chunks(text), chat: (b) => isRound2(b) ? { content: JSON.stringify({ items: [{ index: 0, use: "model" }] }) } : { content: "{}" } });
    await (await post(await form(1))).text();
    const r2 = fake.calls.filter((c) => c.path === "/api/internal/ai/chat" && isRound2(c.body)).at(-1)!;
    const prompt = JSON.stringify(r2.body.messages);
    const block = prompt.slice(prompt.indexOf("配料候选"));
    const ids = [...block.matchAll(/cn_fct6:\d+x?｜/g)].map((m) => m[0].replace("｜", ""));
    expect(ids[0]).toBe("cn_fct6:043123");
    expect(ids[1]).toBe("cn_fct6:047301");
  });

  it("查配料时 searchFoods 收到 ingredient: true，查食物本身时没有", async () => {
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "ROUTE_NOT_CONFIGURED" }), stream: () => chunks(r1Text), chat: (b) => isRound2(b) ? { content: JSON.stringify(R2) } : { content: "{}" } });
    await (await post(await form(1))).text();
    const calls = vi.mocked(foodsSearch.searchFoods).mock.calls;
    const ingredientCalls = calls.filter((c) => c[1]?.ingredient === true);
    const plainCalls = calls.filter((c) => !c[1]?.ingredient);
    expect(ingredientCalls.map((c) => c[0])).toEqual(expect.arrayContaining(["番茄", "鸡蛋", "花生油"]));
    expect(ingredientCalls.every((c) => c[1]?.limit === 3)).toBe(true);
    expect(plainCalls.map((c) => c[0])).toEqual(expect.arrayContaining(["米饭", "番茄炒蛋"]));
  });

  it("事件顺序正确；番茄炒蛋按配料计算，米饭为中国食物成分表", async () => {
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "ROUTE_NOT_CONFIGURED" }), stream: () => chunks(r1Text), chat: (b) => isRound2(b) ? { content: JSON.stringify(R2) } : { content: "{}" } });
    const res = await post(await form(1));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const mealId = Number(res.headers.get("x-meal-id"));
    const ev = sse(await res.text());
    expect(ev.map((e) => e.event)).toEqual(["stage", "thought", "items", "stage", "stage", "matches", "stage", "stage", "items", "stage", "done"]);
    expect(ev[0]!.data).toEqual({ key: "look", state: "start" });
    expect(ev[1]!.data.text).toBe("看到一碗白米饭和一盘番茄炒蛋。\n");
    expect(ev[5]!.data.refs[0]).toMatchObject({ index: 0, label: "米饭（蒸，代表值） · 中国食物成分表" });
    const first = ev[2]!.data.items as any[];
    expect(first.map((i) => i.basisLabel)).toEqual(["估算", "估算"]);
    const final = ev[8]!.data.items as any[];
    expect(final[0]).toMatchObject({ basis: "food", basisLabel: "中国食物成分表", foodId: "cn_fct6:012401x", kcalPer100g: 116, grams: 150, portions: expect.any(Array) });
    expect(final[1]).toMatchObject({ basis: "compose", basisLabel: "按配料计算", ingredients: expect.any(Array) });
    expect(final[1]!.kcalPer100g).toBeGreaterThan(50);
    expect(ev.at(-1)!.data).toEqual({ status: "pending_confirm" });
    const row = await mealRow(mealId);
    expect(row.status).toBe("pending_confirm");
    expect(row.recognize_log.model).toBe("fake-model");
    expect(row.recognize_log.thought).toContain("番茄炒蛋");
    const [[calls]] = await database().query<any[]>("SELECT COUNT(*) AS n FROM meal_items");
    expect(calls.n).toBe(0);
  });

  it("命中我的菜品时用库里的名称与营养；向量不可用时按菜名列出", async () => {
    const dishId = await createDish(7, { name: "小米粥", portionGrams: 300, kcalPer100g: 46, proteinPer100g: 1.4, carbPer100g: 9.8, fatPer100g: 0.4, source: "photo" });
    await addDishImage(7, dishId, await saveImage(7, jpg()), [1, 0, 0]);
    const r1 = { items: [{ name: "粥", kind: "food", grams: 280, kcalPer100g: 60, proteinPer100g: 2, carbPer100g: 12, fatPer100g: 1, dishId }] };
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "X" }), stream: (b) => { expect(JSON.stringify(b.messages)).toContain(`${dishId}: 小米粥`); return [JSON.stringify({ choices: [{ delta: { content: `${MARK}${JSON.stringify(r1)}` } }] })]; }, chat: () => ({ content: JSON.stringify({ items: [{ index: 0, use: "dish", dishId }] }) }) });
    const ev = sse(await (await post(await form(1))).text());
    const items = ev.filter((e) => e.event === "items").at(-1)!.data.items as any[];
    expect(items[0]).toMatchObject({ name: "小米粥", source: "dish", basis: "dish", basisLabel: "我的菜品", kcalPer100g: 46, dishId });
    expect(ev.filter((e) => e.event === "items")[0]!.data.items[0]).toMatchObject({ basis: "dish" });
  });

  it("第 1 轮非法 JSON 时走修 JSON 并成功", async () => {
    const bad = `看图。${MARK}\n${JSON.stringify(R1).slice(0, -1)}`;
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "X" }), stream: () => chunks(bad), chat: (b) => isRound2(b) ? { content: JSON.stringify(R2) } : isFix(b) ? { content: JSON.stringify(R1) } : { content: "nope" } });
    const ev = sse(await (await post(await form(1))).text());
    const fixCall = fake.calls.filter((c) => c.path === "/api/internal/ai/chat" && isFix(c.body));
    expect(fixCall).toHaveLength(1);
    expect(fixCall[0]!.body.responseFormat).toBe("json");
    expect(ev.at(-1)!.data).toMatchObject({ status: "pending_confirm" });
    expect((ev.filter((e) => e.event === "items").at(-1)!.data.items as any[])[0].basis).toBe("food");
  });

  it("清单为空时重试成功", async () => {
    let n = 0;
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "X" }), stream: (b) => { n++; return chunks(n === 1 ? `看图。${MARK}\n{"items":[]}` : (expect(JSON.stringify(b.messages)).toContain("即使看不清"), r1Text)); }, chat: (b) => isRound2(b) ? { content: JSON.stringify(R2) } : { content: "{}" } });
    const ev = sse(await (await post(await form(1))).text());
    expect(n).toBe(2);
    expect(ev.at(-1)!.data).toEqual({ status: "pending_confirm" });
    // 第二段观察文字之前先清空，不和上一段拼在一起
    const thoughts = ev.filter((e) => e.event === "thought");
    const secondStart = thoughts.findIndex((e) => e.data.reset === true);
    expect(secondStart).toBeGreaterThan(0);
    expect(thoughts.slice(0, secondStart).map((e) => e.data.text).join("")).toBe("看图。");
    expect(thoughts.slice(secondStart + 1).map((e) => e.data.text).join("")).toBe("看到一碗白米饭和一盘番茄炒蛋。\n");
    expect(thoughts.filter((e) => e.data.reset).length).toBe(1);
  });

  it("第 2 轮选 search 时联网查询的结果写回每 100 克营养，标签为「联网查询」", async () => {
    const SEARCH = { kcalPer100g: 98, proteinPer100g: 5.1, carbPer100g: 4.8, fatPer100g: 6.6 };
    fake = await startFakeToolbox({
      users: { t: ME }, embed: () => ({ status: 503, code: "X" }),
      models: { search: [{ model: "s", label: "S", isDefault: true }] },
      stream: () => chunks(r1Text),
      chat: (b) => {
        if (b.purpose === "search") return { content: JSON.stringify(SEARCH) };
        return isRound2(b) ? { content: JSON.stringify({ items: [{ index: 0, use: "search" }, R2.items[1]] }) } : { content: "{}" };
      },
    });
    const ev = sse(await (await post(await form(1))).text());
    const rice = (ev.filter((e) => e.event === "items").at(-1)!.data.items as any[])[0]!;
    expect(rice).toMatchObject({ basis: "web", basisLabel: "联网查询", kcalPer100g: 98, proteinPer100g: 5.1, carbPer100g: 4.8, fatPer100g: 6.6 });
    expect(rice).not.toHaveProperty("kcal");
    expect(rice).not.toHaveProperty("protein");
    expect(fake.calls.filter((c) => c.path === "/api/internal/ai/chat" && c.body.purpose === "search").map((c) => c.body.messages[0].content)).toEqual([expect.stringContaining("食物：米饭")]);
    expect(ev.at(-1)!.data).toEqual({ status: "pending_confirm" });
  });

  it("联网查询返回非 JSON 时退回估算", async () => {
    fake = await startFakeToolbox({
      users: { t: ME }, embed: () => ({ status: 503, code: "X" }),
      models: { search: [{ model: "s", label: "S", isDefault: true }] },
      stream: () => chunks(r1Text),
      chat: (b) => b.purpose === "search" ? { content: "查不到" } : isRound2(b) ? { content: JSON.stringify({ items: [{ index: 0, use: "search" }] }) } : { content: "{}" },
    });
    const ev = sse(await (await post(await form(1))).text());
    const rice = (ev.filter((e) => e.event === "items").at(-1)!.data.items as any[])[0]!;
    expect(rice).toMatchObject({ basis: "model", basisLabel: "估算", kcalPer100g: 116 });
    expect(ev.at(-1)!.data).toEqual({ status: "pending_confirm" });
  });

  it("第 2 轮报错时最终 items 等于第 1 轮的", async () => {
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "X" }), stream: () => chunks(r1Text), chat: () => ({ status: 500, code: "X" }) });
    const ev = sse(await (await post(await form(1))).text());
    const all = ev.filter((e) => e.event === "items").map((e) => e.data.items);
    expect(all).toHaveLength(2);
    expect(all[1]).toEqual(all[0]);
    expect(ev.at(-1)!.data).toEqual({ status: "pending_confirm" });
  });

  it("所有模型都失败：done failed UNAVAILABLE，草稿 failed", async () => {
    // 默认模型 a 上游报错，备选 b 也报错
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "X" }), model: "a", models: { vision: [{ model: "a", label: "A", isDefault: true }, { model: "b", label: "B", isDefault: false }] }, stream: () => [], streamStatus: () => 503, chat: () => ({ status: 500, code: "X" }) });
    const res = await post(await form(1));
    const id = Number(res.headers.get("x-meal-id"));
    const ev = sse(await res.text());
    // 换到第 2 个模型前先发一个 reset 观察事件（空文本）
    expect(ev.map((e) => e.event)).toEqual(["stage", "thought", "done"]);
    expect(ev[1]!.data).toEqual({ text: "", reset: true });
    expect(ev.at(-1)!.data).toEqual({ status: "failed", failReason: "UNAVAILABLE" });
    expect(fake.calls.filter((c) => c.path === "/api/internal/ai/chat").map((c) => c.body.model)).toEqual([undefined, "b"]);
    expect(await mealRow(id)).toMatchObject({ status: "failed", fail_reason: "UNAVAILABLE" });
  });

  it("全站上限：done failed BUDGET", async () => {
    fake = await startFakeToolbox({ users: { t: ME }, embed: () => ({ status: 503, code: "X" }), stream: () => [], streamStatus: () => 429 });
    const res = await post(await form(0));
    const id = Number(res.headers.get("x-meal-id"));
    const ev = sse(await res.text());
    expect(ev.at(-1)!.data).toEqual({ status: "failed", failReason: "BUDGET" });
    expect(await mealRow(id)).toMatchObject({ status: "failed", fail_reason: "BUDGET" });
  });

  it("请求中途断开后草稿仍变为 pending_confirm；刷新后能接着看", async () => {
    fake = await startFakeToolbox({ users: { t: ME, o: OTHER }, embed: () => ({ status: 503, code: "X" }), stream: () => chunks(r1Text), chat: (b) => isRound2(b) ? { content: JSON.stringify(R2) } : { content: "{}" } });
    const res = await post(await form(1));
    const id = Number(res.headers.get("x-meal-id"));
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    for (let i = 0; i < 40 && (await mealRow(id)).status !== "pending_confirm"; i++) await new Promise((r) => setTimeout(r, 50));
    expect((await mealRow(id)).status).toBe("pending_confirm");
    const again = sse(await (await events(new Request(`http://x/api/meals/${id}/events`, { headers: { cookie: "tb_session=t" } }), { params: Promise.resolve({ id: String(id) }) })).text());
    expect(again.map((e) => e.event).at(-1)).toBe("done");
    expect(again.filter((e) => e.event === "items").at(-1)!.data.items).toHaveLength(2);
    expect((await events(new Request(`http://x/api/meals/${id}/events`, { headers: { cookie: "tb_session=o" } }), { params: Promise.resolve({ id: String(id) }) })).status).toBe(404);
    const m = await (await getMeal(new Request(`http://x/api/meals/${id}`, { headers: { cookie: "tb_session=t" } }), { params: Promise.resolve({ id: String(id) }) })).json();
    expect(m.meal).toMatchObject({ id, status: "pending_confirm", photos: [expect.any(String)] });
  });

  it("校验失败返回 400 JSON", async () => {
    fake = await startFakeToolbox({ users: { t: ME } });
    const f = new FormData(); f.set("date", "2026-11-28"); f.set("mealType", "dinner");
    const res = await post(f);
    expect(res.status).toBe(400);
    expect(res.headers.get("content-type")).toContain("application/json");
  });
});
