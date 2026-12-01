import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { GET as list, POST as create } from "@/app/api/family/route";
import { DELETE as remove } from "@/app/api/family/[id]/route";
import { GET as view } from "@/app/api/family/view/[ownerId]/route";
import { upsertWeight } from "@/lib/server/repo/weights";
import { upsertSleep } from "@/lib/server/repo/metrics";
import { today } from "@/lib/server/time";
import { addManual } from "@/lib/server/repo/manual";

const ZM = { userId: 1, username: "zm", nickname: "张明", role: "user" as const };
const LX = { userId: 2, username: "linxiao", nickname: "林晓", role: "user" as const };
const r = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
let close: () => Promise<void>;

beforeEach(async () => {
  await resetDb();
  close = (await startFakeToolbox({ users: { z: ZM, l: LX }, lookup: { linxiao: { userId: 2, username: "linxiao", nickname: "林晓" } } })).close;
  await upsertWeight(1, today(), 75.6);
  await upsertSleep(1, today(), { totalMin: 538 }, null);
});
afterEach(() => close());

describe("家人共享", () => {
  it("授权 manual 时返回最近一条血压 / 血糖 / 腰围；未授权时不返回", async () => {
    await addManual(1, { type: "bp", measuredAt: `${today()} 08:00:00`, v1: 150, v2: 95, context: null });
    await addManual(1, { type: "bp", measuredAt: `${today()} 09:00:00`, v1: 146, v2: 92, context: null });
    await addManual(1, { type: "glucose", measuredAt: `${today()} 07:00:00`, v1: 5.6, v2: null, context: "空腹" });
    expect((await create(r("z", "POST", { username: "linxiao", alias: "老婆", scopes: ["body"] }))).status).toBe(201);
    expect((await (await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).json()).manual).toBeUndefined();
    const { id } = (await (await list(r("z", "GET"))).json()).outgoing[0];
    const { PATCH } = await import("@/app/api/family/[id]/route");
    expect((await PATCH(r("z", "PATCH", { scopes: ["body", "manual"] }), { params: Promise.resolve({ id: String(id) }) })).status).toBe(204);
    const v = await (await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).json();
    expect(v.manual).toEqual({
      bp: { v1: 146, v2: 92, measuredAt: `${today()} 09:00` },
      glucose: { v1: 5.6, measuredAt: `${today()} 07:00` },
      waist: null,
    });
  });

  it("分享后对方只能看到授权的类别", async () => {
    expect((await create(r("z", "POST", { username: "linxiao", alias: "老婆", scopes: ["body"] }))).status).toBe(201);
    const incoming = (await (await list(r("l", "GET"))).json()).incoming;
    expect(incoming[0]).toMatchObject({ ownerId: 1, ownerNickname: "张明", scopes: ["body"] });
    const v = await (await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).json();
    expect(v.weight).toEqual({ date: today(), kg: 75.6 });
    expect(v.sleep).toBeUndefined();
  });

  it("未授权查看 404；停止分享后失效；不能分享给自己；找不到用户 404", async () => {
    expect((await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).status).toBe(404);
    const { id } = await (await create(r("z", "POST", { username: "linxiao", alias: "老婆", scopes: ["body", "sleep"] }))).json();
    expect((await remove(r("l", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(404);
    expect((await remove(r("z", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(204);
    expect((await view(r("l", "GET"), { params: Promise.resolve({ ownerId: "1" }) })).status).toBe(404);
    expect((await create(r("z", "POST", { username: "zm", alias: "我", scopes: ["body"] }))).status).toBe(400);
    expect((await create(r("z", "POST", { username: "nobody", alias: "x", scopes: ["body"] }))).status).toBe(404);
  });
});
