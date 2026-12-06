import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveProfile } from "@/lib/server/repo/profile";
import { saveGoal } from "@/lib/server/repo/goal";
import { upsertWeight } from "@/lib/server/repo/weights";
import { addWater } from "@/lib/server/repo/water";
import { addManual } from "@/lib/server/repo/manual";
import { today } from "@/lib/server/time";
import { GET, POST } from "@/app/api/advice/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const ADV = { items: [{ title: "入睡太晚了", detail: "近 7 天平均 02:32 入睡。" }, { title: "减重速度正常", detail: "每周约 0.5 公斤。" }, { title: "晚餐补点碳水", detail: "今天碳水只到 55%。" }] };
let f: Awaited<ReturnType<typeof startFakeToolbox>>;
const req = (m: string) => new Request("http://x", { method: m, headers: { cookie: "tb_session=t" } });

beforeEach(async () => {
  await resetDb();
  f = await startFakeToolbox({ users: { t: ME }, chat: () => ({ content: JSON.stringify(ADV) }) });
  await saveProfile(7, { sex: "male", birthday: "2002-05-20", heightCm: 173, activity: 1.375, kcalOverride: null, waterOverride: null });
  await saveGoal(7, { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
  await upsertWeight(7, "2026-11-28", 75.6);
});
afterEach(() => f.close());

describe("总体建议", () => {
  it("当天只生成一次，刷新时重新生成", async () => {
    expect((await (await GET(req("GET"))).json()).items).toHaveLength(3);
    await GET(req("GET"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(1);
    await POST(req("POST"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(2);
  });

  it("提示词里带上用户的真实数据", async () => {
    await GET(req("GET"));
    const prompt = JSON.stringify(f.calls.find((c) => c.path === "/api/internal/ai/chat")!.body.messages);
    expect(prompt).toContain("75.6");
    expect(prompt).toContain("70");
  });

  it("数据变化后自动重新生成，血压和喝水进入建议输入", async () => {
    await GET(req("GET"));
    await addManual(7, { type: "bp", measuredAt: `${today()} 09:00`, v1: 128, v2: 82, context: null });
    await addWater(7, today(), 500);
    await GET(req("GET"));
    const chats = f.calls.filter((c) => c.path === "/api/internal/ai/chat");
    expect(chats).toHaveLength(2);
    const prompt = JSON.stringify(chats[1]!.body.messages);
    expect(prompt).toContain("128");
    expect(prompt).toContain("waterToday");
    // 数据没再变就不重复生成
    await GET(req("GET"));
    expect(f.calls.filter((c) => c.path === "/api/internal/ai/chat")).toHaveLength(2);
  });

  it("AI 暂时不可用时退回旧建议", async () => {
    const first = await (await GET(req("GET"))).json();
    f.close();
    f = await startFakeToolbox({ users: { t: ME }, chat: () => ({ status: 429, code: "GLOBAL_BUDGET_EXCEEDED" }) });
    await addWater(7, today(), 300);
    const r = await GET(req("GET"));
    expect(r.status).toBe(200);
    expect((await r.json()).items).toEqual(first.items);
  });
});
