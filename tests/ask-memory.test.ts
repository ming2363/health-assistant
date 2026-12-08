import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveSessionSummary } from "@/lib/server/repo/chat";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";

const h = vi.hoisted(() => ({ recall: vi.fn(), remember: vi.fn() }));
vi.mock("@/lib/server/ask/memory", () => ({ recallMemories: h.recall, rememberTurn: h.remember }));

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
let f: Awaited<ReturnType<typeof startFakeToolbox>>;
let lastBody: any;
const req = (m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: "tb_session=t", "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });

beforeEach(async () => {
  await resetDb();
  h.recall.mockResolvedValue(["用户每周练三次哑铃", "用户目标体重 70kg"]);
  h.remember.mockResolvedValue(undefined);
  f = await startFakeToolbox({
    users: { t: ME },
    stream: (body) => { lastBody = body; return [JSON.stringify({ choices: [{ delta: { content: "建议保持每周三次的力量训练。" } }] })]; },
  });
});
afterEach(() => { f.close(); vi.clearAllMocks(); });

describe("问答注入长期记忆与滚动摘要", () => {
  it("记忆随用户消息注入，摘要随系统提示注入，回答后沉淀记忆", async () => {
    const { id } = await (await createSessionApi(req("POST"))).json();
    await saveSessionSummary(id, "用户此前说想减到 70kg", 0);
    const text = await (await ask(req("POST", { text: "我该怎么练" }), params(id))).text();
    expect(text).toContain("event: done");
    const system = lastBody.messages[0].content as string;
    expect(system).toContain("本会话更早对话的摘要：用户此前说想减到 70kg");
    const user = lastBody.messages.at(-1).content as string;
    expect(user).toContain("我该怎么练");
    expect(user).toContain("长期记忆");
    expect(user).toContain("用户每周练三次哑铃");
    expect(h.recall).toHaveBeenCalledWith(7, "我该怎么练");
    expect(h.remember).toHaveBeenCalledWith(7, "我该怎么练", "建议保持每周三次的力量训练。");
  });

  it("没有记忆和摘要时不注入额外内容", async () => {
    h.recall.mockResolvedValue([]);
    const { id } = await (await createSessionApi(req("POST"))).json();
    await (await ask(req("POST", { text: "你好" }), params(id))).text();
    expect(lastBody.messages[0].content).not.toContain("摘要");
    expect(lastBody.messages.at(-1).content).toBe("你好");
  });
});
