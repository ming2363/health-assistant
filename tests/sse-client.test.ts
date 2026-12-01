import { describe, expect, it } from "vitest";
import { readEvents } from "@/components/sse-client";

describe("前端 SSE 事件解析", () => {
  it("按事件名与 JSON 数据产出，跨块拼接", async () => {
    const parts = ['event: step\ndata: {"label":"近 7 天睡眠"}\n\nevent: del', 'ta\ndata: {"text":"你好"}\n\n', 'event: done\ndata: {"messageId":3}\n\n'];
    const stream = new ReadableStream({ start(c) { parts.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close(); } });
    const out = [];
    for await (const e of readEvents(new Response(stream))) out.push(e);
    expect(out).toEqual([{ event: "step", data: { label: "近 7 天睡眠" } }, { event: "delta", data: { text: "你好" } }, { event: "done", data: { messageId: 3 } }]);
  });
});
