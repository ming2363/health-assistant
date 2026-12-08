import type { RecognizeEvent } from "./pipeline";

type Slot = { events: RecognizeEvent[]; done: boolean; subs: Set<(e: RecognizeEvent) => void>; timer?: ReturnType<typeof setTimeout> };
// 单进程内存实现：mealId → 已发事件 + 订阅者；识别结束 60 秒后清理
const slots = new Map<number, Slot>();

// 识别在后台跑，页面断开不影响；返回的 Promise 供调用方选择等待完成
export function startRecognition(mealId: number, run: (emit: (e: RecognizeEvent) => void) => Promise<void>): Promise<void> {
  const old = slots.get(mealId);
  // 重试用同一个 mealId：清掉上一次的清理定时器，免得它到点把这次的事件删了
  if (old?.timer) clearTimeout(old.timer);
  old?.subs.clear();
  const slot: Slot = { events: [], done: false, subs: new Set() };
  slots.set(mealId, slot);
  const emit = (e: RecognizeEvent) => { slot.events.push(e); for (const s of slot.subs) s(e); };
  return run(emit).catch((e) => console.error("识别失败", e)).finally(() => {
    slot.done = true;
    slot.timer = setTimeout(() => { if (slots.get(mealId) === slot) slots.delete(mealId); }, 60_000);
  });
}

// 先把已发事件按顺序补发，再接收新事件；识别已结束且已清理时返回 null
export function subscribe(mealId: number, onEvent: (e: RecognizeEvent) => void): (() => void) | null {
  const slot = slots.get(mealId);
  if (!slot) return null;
  for (const e of slot.events) onEvent(e);
  slot.subs.add(onEvent);
  return () => slot.subs.delete(onEvent);
}

export function isFinished(mealId: number): boolean {
  return slots.get(mealId)?.done ?? true;
}
