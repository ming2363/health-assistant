import type { RecognizeEvent } from "./pipeline";
import { isFinished, subscribe } from "./bus";

const enc = new TextEncoder();
// data 里不带 type（已写在 event 行）
const frame = ({ type, ...data }: RecognizeEvent) => enc.encode(`event: ${type}\ndata: ${JSON.stringify(data)}\n\n`);

// 把事件流写成 SSE；客户端断开只取消订阅。识别已结束时用 fallback 拼出事件发完即关
export function eventResponse(mealId: number, fallback: () => RecognizeEvent[], headers: Record<string, string> = {}): Response {
  let unsub: (() => void) | null = null;
  const stream = new ReadableStream<Uint8Array>({
    start(ctrl) {
      let closed = false, sawDone = false;
      const close = () => { if (!closed) { closed = true; unsub?.(); unsub = null; ctrl.close(); } };
      const onEvent = (e: RecognizeEvent) => { if (closed) return; ctrl.enqueue(frame(e)); if (e.type === "done") { sawDone = true; close(); } };
      unsub = subscribe(mealId, onEvent);
      if (!unsub) { for (const e of fallback()) onEvent(e); if (!sawDone) close(); return; }
      if (isFinished(mealId) && !sawDone) close();
    },
    cancel() { unsub?.(); unsub = null; },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache", ...headers } });
}
