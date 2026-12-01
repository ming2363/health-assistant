import { afterEach, describe, expect, it, vi } from "vitest";
import { activePortion, commitDraft, fetchFollow, formatSeconds, mergeItems, stepItem, stepGrams, type CardItem } from "@/app/meal/recognize-logic";

const item = (i: number, p: Partial<CardItem> = {}): CardItem => ({ name: `菜${i}`, grams: 150, kcalPer100g: 100, proteinPer100g: 5, carbPer100g: 10, fatPer100g: 5, source: "ai", dishId: null, foodId: null, basis: "model", basisLabel: "估算", gramsBasis: null, portions: [], ingredients: [], confidence: 0.5, edited: false, pickedFromLibrary: false, ...p });

describe("识别界面纯逻辑", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("事件流请求被新的请求 abort 时返回 null，不抛未处理的拒绝", async () => {
    vi.stubGlobal("fetch", (_url: string, init: RequestInit) => new Promise<Response>((_resolve, reject) => {
      init.signal!.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
    }));
    const ctrl = new AbortController();
    const pending = fetchFollow("/health/api/meals/1/events", { signal: ctrl.signal });
    ctrl.abort();
    await expect(pending).resolves.toBeNull();
  });
  it("克数步进边界", () => {
    expect(stepGrams(150, 10)).toBe(160);
    expect(stepGrams(5, -10)).toBe(1);
    expect(stepGrams(2995, 10)).toBe(3000);
  });
  it("份量选项高亮", () => {
    const portions = [{ label: "小碗", grams: 100 }, { label: "中碗", grams: 150 }];
    expect(activePortion(portions, 150)).toBe(1);
    expect(activePortion(portions, 151)).toBe(-1);
    expect(activePortion([], 150)).toBe(-1);
  });
  it("用时格式", () => {
    expect(formatSeconds(6200)).toBe("6.2 秒");
    expect(formatSeconds(240)).toBe("0.2 秒");
  });
  it("克数草稿失焦落定：空或非数字恢复原值，超出范围截到边界", () => {
    expect(commitDraft(item(0, { grams: 100, gramDraft: "200" }))).toEqual({ grams: 200, gramDraft: undefined });
    expect(commitDraft(item(0, { grams: 100, gramDraft: "" })).grams).toBe(100);
    expect(commitDraft(item(0, { grams: 100, gramDraft: "abc" })).grams).toBe(100);
    expect(commitDraft(item(0, { grams: 100, gramDraft: "0" })).grams).toBe(1);
    expect(commitDraft(item(0, { grams: 100, gramDraft: "5000" })).grams).toBe(3000);
  });
  it("克数步进基于草稿或已提交的克数，步进后草稿清空", () => {
    expect(stepItem(item(0, { grams: 100, gramDraft: "200" }), 10)).toEqual({ grams: 210, gramDraft: undefined });
    expect(stepItem(item(0, { grams: 100 }), 10).grams).toBe(110);
    expect(stepItem(item(0, { grams: 2995 }), 10).grams).toBe(3000);
    expect(stepItem(item(0, { grams: 5 }), -10).grams).toBe(1);
    // 长按：每次基于上一次的结果
    let cur = item(0, { grams: 100 });
    for (let k = 0; k < 3; k++) cur = { ...cur, ...stepItem(cur, 10) };
    expect(cur.grams).toBe(130);
  });
  it("第二次 items 原位更新，标出数值变化的项，保留用户改过的克数", () => {
    const prev = [item(0), item(1, { edited: true, grams: 300 })];
    const { items, changed } = mergeItems(prev, [item(0, { kcalPer100g: 116, basis: "food" }), item(1, { kcalPer100g: 95, basis: "compose" })]);
    expect([...changed]).toEqual([0, 1]);
    expect(items[0]!.kcalPer100g).toBe(116);
    expect(items[1]).toMatchObject({ grams: 300, edited: true });
    expect(mergeItems([], [item(0)]).items[0]).toMatchObject({ edited: false });
  });
});
