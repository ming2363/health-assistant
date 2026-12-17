import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { askRunning, askSseResponse, startAskRun } from "@/lib/server/ask/bus";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { GET as getSessionApi } from "@/app/api/ask/sessions/[id]/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";
import { GET as stream } from "@/app/api/ask/sessions/[id]/stream/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const req = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

let close: () => Promise<void>;
beforeEach(resetDb);
afterEach(() => close?.());

describe("问答后台运行与断线续传", () => {
  it("客户端断开连接后回答仍在后台完成并落库，续传接口能重放全部事件", async () => {
    close = (await startFakeToolbox({
      users: { t: ME },
      stream: () => [
        JSON.stringify({ choices: [{ delta: { content: "第一段。" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "第二段。" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "第三段。" } }] }),
      ],
    })).close;
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const res = await ask(req("t", "POST", { text: "今天怎么吃" }), params(id));
    // 模拟切后台：读到第一块就断开
    const reader = res.body!.getReader();
    await reader.read();
    await reader.cancel();
    // 续传接口从头重放并直播到 done
    const text = await (await stream(req("t", "GET"), params(id))).text();
    expect(text).toContain("第一段。");
    expect(text).toContain("第三段。");
    expect(text).toContain("event: done");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages.at(-1)).toMatchObject({ role: "assistant", content: "第一段。第二段。第三段。" });
  });

  it("同一会话运行中再次提问返回 409；无运行时续传接口返回 idle", async () => {
    close = (await startFakeToolbox({ users: { t: ME } })).close;
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    // 无运行：idle
    expect(await (await stream(req("t", "GET"), params(id))).text()).toContain("event: idle");
    // 手动占一个进行中的运行：POST 应 409
    let finish!: () => void;
    startAskRun(id, () => new Promise<void>((r) => { finish = r; }));
    expect(askRunning(id)).toBe(true);
    expect((await ask(req("t", "POST", { text: "在吗" }), params(id))).status).toBe(409);
    finish();
  });

  it("运行结束后事件保留供短暂重放，60 秒后清理为 idle", async () => {
    vi.useFakeTimers();
    try {
      startAskRun(999, async (emit) => { emit("done", { messageId: 1 }); });
      await vi.advanceTimersByTimeAsync(0);
      expect(await askSseResponse(999).text()).toContain("event: done");
      await vi.advanceTimersByTimeAsync(61_000);
      expect(await askSseResponse(999).text()).toContain("event: idle");
    } finally { vi.useRealTimers(); }
  });
});
