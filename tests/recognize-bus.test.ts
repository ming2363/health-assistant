import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { isFinished, startRecognition, subscribe } from "@/lib/server/recognize/bus";
import type { RecognizeEvent } from "@/lib/server/recognize/pipeline";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("识别事件总线", () => {
  it("同一餐重试后，上一次的清理定时器不会删掉新的事件", async () => {
    // 第一次：启动后立刻结束，排下 60 秒后的清理
    startRecognition(1, async () => {});
    await vi.advanceTimersByTimeAsync(0);
    expect(isFinished(1)).toBe(true);
    // 第二次：同 mealId 重试，这次不结束（识别还在跑）
    startRecognition(1, () => new Promise<void>(() => {}));
    await vi.advanceTimersByTimeAsync(0);
    expect(isFinished(1)).toBe(false);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(subscribe(1, () => {})).not.toBeNull();
    expect(isFinished(1)).toBe(false);
  });

  it("不重试时 60 秒后照常清理", async () => {
    startRecognition(2, async () => {});
    await vi.advanceTimersByTimeAsync(0);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(subscribe(2, () => {})).toBeNull();
  });

  it("重试时清掉旧订阅者，新订阅者能收到事件", async () => {
    const got: RecognizeEvent[] = [];
    startRecognition(3, () => new Promise<void>(() => {}));
    const unsub1 = subscribe(3, (e) => got.push(e))!;
    startRecognition(3, (emit) => { emit({ type: "stage", key: "look", state: "start" }); return Promise.resolve(); });
    unsub1();
    subscribe(3, (e) => got.push(e));
    await vi.advanceTimersByTimeAsync(0);
    // 旧订阅者被清掉后不应再收到；新订阅者补发收到 1 条
    expect(got).toHaveLength(1);
  });
});
