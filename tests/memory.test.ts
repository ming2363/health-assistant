import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { createSession, addMessage, getSessionSummary } from "@/lib/server/repo/chat";
import { updateSummary } from "@/lib/server/ask/summary";
import { POST as chatShim } from "@/app/api/memory-llm/v1/chat/completions/route";
import { POST as embedShim } from "@/app/api/memory-llm/v1/embeddings/route";

const h = vi.hoisted(() => ({ search: vi.fn(), add: vi.fn(), ctor: vi.fn() }));
vi.mock("mem0ai/oss", () => ({ Memory: class { constructor(c: unknown) { h.ctor(c); } search = h.search; add = h.add; } }));

let f: Awaited<ReturnType<typeof startFakeToolbox>>;
let captured: any;
const req = (body: unknown, tok = "mem-secret") => new Request("http://x", { method: "POST", headers: { authorization: `Bearer ${tok}`, "content-type": "application/json" }, body: JSON.stringify(body) });
// 每个用例拿全新模块，重置记忆单例
const freshMemory = () => import("@/lib/server/ask/memory");

beforeEach(async () => {
  await resetDb();
  captured = null;
  process.env.MEMORY_SECRET = "mem-secret";
  process.env.MEMORY_USER_ID = "99";
  process.env.QDRANT_URL = "http://127.0.0.1:6333";
  f = await startFakeToolbox({
    chat: (body) => { captured = body; return { content: '{"facts":["用户每周练三次哑铃"]}' }; },
    embed: (body) => { captured = body; return body.inputs.map(() => [0.1, 0.2]); },
  });
});
afterEach(() => {
  f.close();
  delete process.env.MEMORY_SECRET;
  delete process.env.MEMORY_USER_ID;
  delete process.env.QDRANT_URL;
  vi.clearAllMocks();
  vi.resetModules();
});

describe("记忆 shim 接口", () => {
  it("chat/completions 转网关，记账归服务账号，JSON 模式透传", async () => {
    const res = await chatShim(req({ model: "deepseek-v4.1-flash-1017", messages: [{ role: "user", content: "hi" }], response_format: { type: "json_object" } }));
    expect(res.status).toBe(200);
    const j = await res.json();
    expect(j.choices[0].message.content).toBe('{"facts":["用户每周练三次哑铃"]}');
    expect(captured.userId).toBe(99);
    expect(captured.responseFormat).toBe("json");
    expect(captured.stream).toBe(false);
  });

  it("embeddings 支持字符串与数组输入", async () => {
    const j = await (await embedShim(req({ input: ["a", "b"] }))).json();
    expect(j.data.map((d: any) => d.embedding)).toEqual([[0.1, 0.2], [0.1, 0.2]]);
    expect(captured.inputs).toEqual([{ text: "a" }, { text: "b" }]);
    expect(captured.userId).toBe(99);
    const j2 = await (await embedShim(req({ input: "a" }))).json();
    expect(j2.data.length).toBe(1);
  });

  it("密钥不对返回 401", async () => {
    expect((await chatShim(req({ messages: [{ role: "user", content: "hi" }] }, "wrong"))).status).toBe(401);
    expect((await embedShim(req({ input: "a" }, "wrong"))).status).toBe(401);
  });
});

describe("长期记忆模块", () => {
  it("召回按用户过滤，空条目剔除，配置指向自托管 Qdrant", async () => {
    h.search.mockResolvedValue({ results: [{ memory: "用户每周练三次哑铃" }, { memory: "" }] });
    const { recallMemories } = await freshMemory();
    expect(await recallMemories(7, "怎么练")).toEqual(["用户每周练三次哑铃"]);
    expect(h.search.mock.calls[0]![1].filters.user_id).toBe("7");
    const cfg = h.ctor.mock.calls[0]![0];
    expect(cfg.vectorStore.config.url).toBe("http://127.0.0.1:6333");
    expect(cfg.vectorStore.config.embeddingModelDims).toBe(2560);
    expect(cfg.disableHistory).toBe(true);
  });

  it("检索失败静默返回空", async () => {
    h.search.mockRejectedValue(new Error("qdrant 挂了"));
    const { recallMemories } = await freshMemory();
    expect(await recallMemories(7, "怎么练")).toEqual([]);
  });

  it("未配置 QDRANT_URL 时整体禁用", async () => {
    delete process.env.QDRANT_URL;
    const { recallMemories, rememberTurn, memoryEnabled } = await freshMemory();
    expect(memoryEnabled()).toBe(false);
    expect(await recallMemories(7, "x")).toEqual([]);
    await rememberTurn(7, "q", "a");
    expect(h.search).not.toHaveBeenCalled();
    expect(h.add).not.toHaveBeenCalled();
  });

  it("沉淀记忆带用户归属，超长截断", async () => {
    h.add.mockResolvedValue({});
    const { rememberTurn } = await freshMemory();
    await rememberTurn(7, "q".repeat(5000), "回答");
    const [messages, cfg] = h.add.mock.calls[0]!;
    expect(messages[0].content.length).toBe(4000);
    expect(messages[1].content).toBe("回答");
    expect(cfg.userId).toBe("7");
  });
});

describe("会话滚动摘要", () => {
  it("超出窗口的旧消息压缩进摘要，增量更新不重复", async () => {
    const sid = await createSession(7, "t");
    const ids: number[] = [];
    for (let i = 1; i <= 14; i++) ids.push(await addMessage(sid, i % 2 ? "user" : "assistant", `消息${i}`));
    await updateSummary(7, sid);
    const s1 = await getSessionSummary(sid);
    expect(s1.summary).toBe('{"facts":["用户每周练三次哑铃"]}');
    expect(s1.upto).toBe(ids[3]);
    expect(captured.model).toBe("deepseek-v4.1-flash-1017");
    expect(captured.userId).toBe(7);
    const lines = captured.messages[1].content as string;
    expect(lines).toContain("消息1");
    expect(lines).toContain("消息4");
    expect(lines).not.toContain("消息5");
    // 没有新滑出的消息：不再调模型
    captured = null;
    await updateSummary(7, sid);
    expect(captured).toBeNull();
    // 再来 2 条：只摘要新滑出的 2 条，并带上已有摘要
    await addMessage(sid, "user", "消息15");
    await addMessage(sid, "assistant", "消息16");
    await updateSummary(7, sid);
    const lines2 = captured.messages[1].content as string;
    expect(lines2).toContain("已有摘要：");
    expect(lines2).toContain("消息5");
    expect(lines2).toContain("消息6");
    expect(lines2).not.toContain("消息7");
    expect((await getSessionSummary(sid)).upto).toBe(ids[5]);
  });

  it("消息不足窗口时不摘要", async () => {
    const sid = await createSession(7, "t");
    await addMessage(sid, "user", "你好");
    await updateSummary(7, sid);
    expect(captured).toBeNull();
    expect((await getSessionSummary(sid)).summary).toBeNull();
  });
});
