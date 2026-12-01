import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { GET as getProfile, PUT as putProfile } from "@/app/api/profile/route";
import { PUT as putGoal } from "@/app/api/goal/route";
import { POST as postWeight } from "@/app/api/weights/route";
import { POST as postWater } from "@/app/api/water/route";
import { DELETE as delWater } from "@/app/api/water/[id]/route";
import { latestWeight } from "@/lib/server/repo/weights";
import { waterOfDay } from "@/lib/server/repo/water";
import { today } from "@/lib/server/time";

const A = { userId: 1, username: "a", nickname: "A", role: "user" as const };
const B = { userId: 2, username: "b", nickname: "B", role: "user" as const };
const r = (tok: string, method: string, body?: unknown) => new Request("http://x/health/api", { method, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
let close: () => Promise<void>;
beforeEach(async () => { await resetDb(); close = (await startFakeToolbox({ users: { ta: A, tb: B } })).close; });
afterEach(() => close());

describe("档案、目标、体重、喝水", () => {
  it("保存并读取档案与目标", async () => {
    expect((await putProfile(r("ta", "PUT", { sex: "male", birthday: "1996-05-15", heightCm: 175, activity: 1.375, kcalOverride: null, waterOverride: null }))).status).toBe(204);
    expect((await putGoal(r("ta", "PUT", { startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 }))).status).toBe(204);
    const body = await (await getProfile(r("ta", "GET"))).json();
    expect(body.profile).toMatchObject({ sex: "male", heightCm: 175, activity: 1.375 });
    expect(body.goal).toEqual({ startDate: "2026-10-01", startWeight: 80, targetWeight: 70, planDays: 140 });
  });

  it("同一天体重覆盖", async () => {
    await postWeight(r("ta", "POST", { date: "2026-11-28", kg: 75.8 }));
    await postWeight(r("ta", "POST", { date: "2026-11-28", kg: 75.6 }));
    expect(await latestWeight(1)).toEqual({ date: "2026-11-28", kg: 75.6 });
  });

  it("喝水只能删自己的记录", async () => {
    const { id } = await (await postWater(r("ta", "POST", { ml: 250 }))).json();
    expect((await delWater(r("tb", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(404);
    expect((await waterOfDay(1, today())).total).toBe(250);
    expect((await delWater(r("ta", "DELETE"), { params: Promise.resolve({ id: String(id) }) })).status).toBe(204);
    expect((await waterOfDay(1, today())).total).toBe(0);
  });

  it("参数越界返回 400", async () => {
    expect((await postWeight(r("ta", "POST", { date: "2026-11-28", kg: 500 }))).status).toBe(400);
    expect((await postWater(r("ta", "POST", { ml: 0 }))).status).toBe(400);
  });
});
