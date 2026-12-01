import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as tools from "@/lib/server/ask/tools";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { upsertSleep } from "@/lib/server/repo/metrics";
import { today } from "@/lib/server/time";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { GET as getSessionApi } from "@/app/api/ask/sessions/[id]/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const OTHER = { userId: 8, username: "o", nickname: "O", role: "user" as const };
// runTool 包一层可注入失败，默认走原实现
vi.mock("@/lib/server/ask/tools", async (orig) => { const m = await orig<typeof import("@/lib/server/ask/tools")>(); return { ...m, runTool: vi.fn(m.runTool) }; });

let f: Awaited<ReturnType<typeof startFakeToolbox>>;
let round = 0;
const req = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

beforeEach(async () => {
  await resetDb();
  round = 0;
  // 用当天日期，保证落在「近 7 天」窗口内
  await upsertSleep(7, today(), { totalMin: 538, score: 81, bedTime: "03:07" }, null);
  f = await startFakeToolbox({
    users: { t: ME, o: OTHER },
    // 第 1 轮：要求调用 get_sleep；第 2 轮：基于工具结果给出回答
    stream: (body) => {
      round++;
      if (round === 1) return [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_sleep", arguments: "" } }] } }] }), JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, function: { arguments: "{\"days\":7}" } }] } }] })];
      const toolMsg = body.messages.find((m: any) => m.role === "tool");
      return [JSON.stringify({ choices: [{ delta: { content: toolMsg.content.includes("03:07") ? "你昨晚 03:07 入睡，" : "没数据" } }] }), JSON.stringify({ choices: [{ delta: { content: "建议提前到 1 点前。" } }] })];
    },
  });
});
afterEach(() => { f.close(); vi.mocked(tools.runTool).mockReset(); });

describe("健康问答", () => {
  it("调用工具取数后流式回答，并保存消息", async () => {
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "我最近睡得怎么样" }), params(id))).text();
    expect(text).toContain("event: step");
    expect(text).toContain("近 7 天睡眠");
    expect(text).toContain("你昨晚 03:07 入睡，");
    expect(text).toContain("event: refs");
    expect(text).toContain("event: done");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages.map((m: any) => m.role)).toEqual(["user", "assistant"]);
    expect(messages[1].content).toBe("你昨晚 03:07 入睡，建议提前到 1 点前。");
    expect(messages[1].refs[0].href).toBe("/data#sleep");
  });

  it("不能访问别人的会话", async () => {
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    expect((await getSessionApi(req("o", "GET"), params(id))).status).toBe(404);
    expect((await ask(req("o", "POST", { text: "x" }), params(id))).status).toBe(404);
  });

  it("工具执行出错时把「暂时查不到」交给模型，回答照常完成", async () => {
    f.close();
    f = await startFakeToolbox({
      users: { t: ME },
      stream: (body) => {
        const toolMsg = body.messages.find((m: any) => m.role === "tool");
        if (!toolMsg) return [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_sleep", arguments: '{"days":7}' } }] } }] })];
        return [JSON.stringify({ choices: [{ delta: { content: toolMsg.content.includes("暂时查不到") ? "暂时查不到你的睡眠记录，" : "有数据" } }] }), JSON.stringify({ choices: [{ delta: { content: "一般建议 11 点前入睡。" } }] })];
      },
    });
    vi.mocked(tools.runTool).mockRejectedValueOnce(new Error("数据库断开"));
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "我最近睡得怎么样" }), params(id))).text();
    expect(text).toContain("event: done");
    expect(text).not.toContain("event: error");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[1].content).toBe("暂时查不到你的睡眠记录，一般建议 11 点前入睡。");
  });

  it("第一次流中途断开：已出的文字被 reset 清掉，换下一个模型重做后回答完整", async () => {
    f.close();
    let n = 0;
    f = await startFakeToolbox({
      users: { t: ME },
      models: { text: [{ model: "a", label: "A", isDefault: true }, { model: "b", label: "B", isDefault: false }] },
      stream: () => {
        n++;
        if (n === 1) return [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_sleep", arguments: '{"days":7}' } }] } }] })];
        if (n === 2) return [JSON.stringify({ choices: [{ delta: { content: "你昨晚 03:07 入睡，" } }] }), JSON.stringify({ choices: [{ delta: { content: "建议" } }] })];
        return [JSON.stringify({ choices: [{ delta: { content: "你昨晚 03:07 入睡，建议提前到 1 点前。" } }] })];
      },
      cutStream: (_body, k) => k === 2,
    });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "我最近睡得怎么样" }), params(id))).text();
    expect(text).toContain("event: reset");
    expect(text.match(/event: delta/g)?.length).toBe(3);
    expect(text.indexOf("event: reset")).toBeLessThan(text.lastIndexOf("你昨晚 03:07 入睡，建议提前到 1 点前。"));
    expect(text).toContain("event: done");
    // 第 2 轮沿用第 1 轮实际用到的模型；断开后第 3 次请求换成 b
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat").map((c) => c.body.model)).toEqual([undefined, "a", "b"]);
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[1].content).toBe("你昨晚 03:07 入睡，建议提前到 1 点前。");
  });

  it("没出文字就断开：不发 reset，直接换模型重做这一轮", async () => {
    f.close();
    let n = 0;
    const toolCall = [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_sleep", arguments: '{"days":7}' } }] } }] }), JSON.stringify({ choices: [{ delta: {} }] })];
    f = await startFakeToolbox({
      users: { t: ME },
      models: { text: [{ model: "a", label: "A", isDefault: true }, { model: "b", label: "B", isDefault: false }] },
      stream: () => { n++; return n <= 2 ? toolCall : [JSON.stringify({ choices: [{ delta: { content: "先查一下" } }] }), JSON.stringify({ choices: [{ delta: { content: "。" } }] })]; },
      cutStream: (_body, k) => k === 1,
    });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "你好" }), params(id))).text();
    expect(text).not.toContain("event: reset");
    expect(text).toContain("event: done");
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat").map((c) => c.body.model)).toEqual([undefined, "b", "b"]);
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[1].content).toBe("先查一下。");
  });

  it("断流重做时不重新调工具，step 不重复发，依据和步骤都保留", async () => {
    f.close();
    let n = 0;
    f = await startFakeToolbox({
      users: { t: ME },
      models: { text: [{ model: "a", label: "A", isDefault: true }, { model: "b", label: "B", isDefault: false }] },
      stream: (body) => {
        n++;
        if (!body.messages.some((m: any) => m.role === "tool")) return [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name: "get_sleep", arguments: '{"days":7}' } }] } }] })];
        // 第 2 次（带工具结果的回答流）出两块后断开；第 3 次只重做回答
        if (n === 2) return [JSON.stringify({ choices: [{ delta: { content: "半截" } }] }), JSON.stringify({ choices: [{ delta: { content: "回答" } }] })];
        return [JSON.stringify({ choices: [{ delta: { content: "你昨晚 03:07 入睡，建议提前到 1 点前。" } }] })];
      },
      cutStream: (_body, k) => k === 2,
    });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "我最近睡得怎么样" }), params(id))).text();
    expect(text.match(/event: reset/g)?.length).toBe(1);
    expect(text.match(/event: step/g)?.length).toBe(1);
    expect(text.match(/event: delta/g)?.length).toBe(3);
    expect(text.indexOf("event: reset")).toBeLessThan(text.lastIndexOf("你昨晚 03:07 入睡"));
    const refsLine = text.split("\n\n").find((b) => b.includes("event: refs"))!;
    expect(refsLine).toContain("/data#sleep");
    expect(text).toContain("event: done");
    // 只调了一次工具（第 1 次），断流后没有再调
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat").length).toBe(3);
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[1].content).toBe("你昨晚 03:07 入睡，建议提前到 1 点前。");
    expect(messages[1].steps).toEqual(["近 7 天睡眠"]);
    expect(messages[1].refs[0].href).toBe("/data#sleep");
  });

  it("换了两次仍失败才发 error，并且没有 done", async () => {
    f.close();
    f = await startFakeToolbox({
      users: { t: ME },
      models: { text: [{ model: "a", label: "A", isDefault: true }, { model: "b", label: "B", isDefault: false }, { model: "c", label: "C", isDefault: false }] },
      stream: () => [JSON.stringify({ choices: [{ delta: { content: "半截" } }] }), JSON.stringify({ choices: [{ delta: { content: "话" } }] })],
      cutStream: () => true,
    });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "你好" }), params(id))).text();
    expect(text.match(/event: reset/g)?.length).toBe(2);
    expect(text).toContain("event: error");
    expect(text).not.toContain("event: done");
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat").map((c) => c.body.model)).toEqual([undefined, "b", "c"]);
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages.map((m: any) => m.role)).toEqual(["user"]);
  });

  it("请求里的 model 透传给百宝箱", async () => {
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    await (await ask(req("t", "POST", { text: "你好", model: "m-b" }), params(id))).text();
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat").every((c) => c.body.model === "m-b")).toBe(true);
  });
});
