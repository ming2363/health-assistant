import type { DraftItem } from "@/lib/server/recognize/choose";
import { effectiveGrams, settleGrams } from "@/lib/calc/nutrition";

export type CardItem = DraftItem & { edited: boolean; pickedFromLibrary: boolean; gramDraft?: string; recipe?: Array<[string, number]> | null };
export type StageState = { state: "wait" | "run" | "done"; ms?: number };

// 克数步进：每次 10 克，限制在 1–3000
export function stepGrams(grams: number, delta: number): number {
  return Math.min(3000, Math.max(1, Math.round(grams) + delta));
}

// 失焦：把输入框里的草稿落定成克数
export function commitDraft(item: CardItem): { grams: number; gramDraft: undefined } {
  return { grams: settleGrams(item), gramDraft: undefined };
}

// 点「+」「−」：按草稿（有效时）或已提交的克数步进，草稿清空
export function stepItem(item: CardItem, delta: number): { grams: number; gramDraft: undefined } {
  return { grams: stepGrams(effectiveGrams(item), delta), gramDraft: undefined };
}

// 当前克数等于某个份量选项时该选项高亮；没有命中返回 -1
export function activePortion(portions: Array<{ grams: number }>, grams: number): number {
  return portions.findIndex((p) => p.grams === Math.round(grams));
}

export function formatSeconds(ms: number): string {
  return `${(ms / 1000).toFixed(1)} 秒`;
}

// 第二次收到 items 时原位更新；返回数值有变化的下标（闪一下底色）
export function mergeItems(prev: CardItem[], incoming: CardItem[]): { items: CardItem[]; changed: Set<number> } {
  const changed = new Set<number>();
  const items = incoming.map((it, i) => {
    const old = prev[i];
    if (old && (old.kcalPer100g !== it.kcalPer100g || old.basis !== it.basis)) changed.add(i);
    // 用户在第 1 轮后改过的克数保留
    return old && old.edited ? { ...it, grams: old.grams, edited: true } : { ...it, edited: false, pickedFromLibrary: false };
  });
  return { items, changed };
}

// 发起事件流请求：被新的请求 abort 时 fetch 以 AbortError 拒绝，这里吞掉并返回 null
export async function fetchFollow(url: string, init: RequestInit): Promise<Response | null> {
  try { return await fetch(url, init); } catch (e) { if ((e as Error)?.name === "AbortError") return null; throw e; }
}
