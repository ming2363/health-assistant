import { afterEach, describe, expect, it } from "vitest";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { requireUser } from "@/lib/server/auth";
import { aiChat } from "@/lib/server/toolbox";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
let close: () => Promise<void>;
afterEach(() => close());

describe("鉴权与百宝箱客户端", () => {
  it("有效 Cookie 返回身份，60 秒内不重复校验", async () => {
    const f = await startFakeToolbox({ users: { tok: ME } });
    close = f.close;
    const req = () => new Request("http://x/health/api", { headers: { cookie: "a=1; tb_session=tok" } });
    expect(await requireUser(req())).toEqual(ME);
    await requireUser(req());
    expect(f.calls.filter((c) => c.path === "/api/internal/auth/verify").length).toBe(1);
  });

  it("无 Cookie 或无效抛 401", async () => {
    const f = await startFakeToolbox({ users: {} });
    close = f.close;
    await expect(requireUser(new Request("http://x"))).rejects.toMatchObject({ status: 401 });
    await expect(requireUser(new Request("http://x", { headers: { cookie: "tb_session=bad" } }))).rejects.toMatchObject({ status: 401 });
  });

  it("对话请求默认关闭深度思考；显式传入 extra 时以传入为准", async () => {
    const f = await startFakeToolbox({ chat: () => ({ content: "ok" }) });
    close = f.close;
    await aiChat(7, { purpose: "text", messages: [] });
    await aiChat(7, { purpose: "vision", messages: [], extra: { enable_thinking: true } });
    expect(f.calls[0]!.body.extra).toEqual({ enable_thinking: false });
    expect(f.calls[1]!.body.extra).toEqual({ enable_thinking: true });
  });

  it("AI 额度用完透传 429 错误码", async () => {
    const f = await startFakeToolbox({ chat: () => ({ status: 429, code: "GLOBAL_BUDGET_EXCEEDED" }) });
    close = f.close;
    await expect(aiChat(7, { purpose: "text", messages: [] })).rejects.toMatchObject({ status: 429, code: "GLOBAL_BUDGET_EXCEEDED" });
  });
});
