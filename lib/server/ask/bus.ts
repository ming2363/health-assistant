import type { AskEmit } from "./run";

export type AskEvent = { event: string; data: unknown };
type Slot = { events: AskEvent[]; done: boolean; subs: Set<(e: AskEvent) => void>; timer?: ReturnType<typeof setTimeout> };
// 单进程内存实现：sessionId → 已发事件 + 订阅者；运行结束 60 秒后清理（答案已落库，之后以数据库为准）
const slots = new Map<number, Slot>();

export function askRunning(sessionId: number): boolean {
  const s = slots.get(sessionId);
  return !!s && !s.done;
}

// 问答在后台跑，客户端断开/切后台不影响；同一会话同时只允许一个运行
export function startAskRun(sessionId: number, run: (emit: AskEmit) => Promise<void>): boolean {
  const old = slots.get(sessionId);
  if (old && !old.done) return false;
  if (old?.timer) clearTimeout(old.timer);
  const slot: Slot = { events: [], done: false, subs: new Set() };
  slots.set(sessionId, slot);
  // 单个订阅者出错只踢掉它，不影响运行和其他订阅者；运行已结束后不再接受迟到事件
  const emit: AskEmit = (event, data) => {
    if (slot.done) return;
    const e = { event, data };
    slot.events.push(e);
    for (const s of [...slot.subs]) { try { s(e); } catch { slot.subs.delete(s); } }
  };
  const finish = () => {
    slot.done = true;
    slot.timer = setTimeout(() => { if (slots.get(sessionId) === slot) slots.delete(sessionId); }, 60_000);
  };
  // 看门狗：上游流挂起等异常导致运行永不结束时，10 分钟后强制收尾，避免会话被 409 永久锁死
  const watchdog = setTimeout(() => { if (!slot.done) { emit("error", { code: "AI_TIMEOUT" }); finish(); } }, 600_000);
  void run(emit).catch((e) => { console.error("问答运行失败", e); emit("error", { code: "FAILED" }); }).finally(() => {
    clearTimeout(watchdog);
    if (!slot.done) finish();
  });
  return true;
}

// 先把已发事件按顺序补发，再接收新事件；运行已结束且已清理时返回 null
function subscribeAsk(sessionId: number, onEvent: (e: AskEvent) => void): (() => void) | null {
  const slot = slots.get(sessionId);
  if (!slot) return null;
  for (const e of slot.events) onEvent(e);
  slot.subs.add(onEvent);
  return () => slot.subs.delete(onEvent);
}

const enc = new TextEncoder();
const SSE_HEADERS = { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", "x-accel-buffering": "no" };

// SSE 传输层：订阅总线把事件推给客户端；done/error 后关闭；无运行可订阅时发 idle 让客户端改读数据库
export function askSseResponse(sessionId: number): Response {
  let closed = false;
  let unsub: (() => void) | null = null;
  let ping: ReturnType<typeof setInterval> | undefined;
  const stop = () => { closed = true; unsub?.(); if (ping) clearInterval(ping); };
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      const send = (e: AskEvent) => {
        if (closed) return;
        ctrl.enqueue(enc.encode(`event: ${e.event}\ndata: ${JSON.stringify(e.data)}\n\n`));
        if (e.event === "done" || e.event === "error") { stop(); ctrl.close(); }
      };
      unsub = subscribeAsk(sessionId, send);
      if (!unsub) { closed = true; ctrl.enqueue(enc.encode("event: idle\ndata: {}\n\n")); ctrl.close(); return; }
      if (closed) { unsub(); return; }
      // 心跳注释帧：识别/长工具调用期间长时间无事件时，防止反向代理按空闲超时断连
      ping = setInterval(() => { if (!closed) { try { ctrl.enqueue(enc.encode(": ping\n\n")); } catch { stop(); } } }, 15_000);
    },
    cancel() { stop(); },
  });
  return new Response(stream, { headers: SSE_HEADERS });
}
