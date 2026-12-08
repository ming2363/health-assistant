import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { database } from "@/lib/server/db";
import { today } from "@/lib/server/time";
import { applyDraft, createDraft, getDraft, parseOps } from "@/lib/server/ask/drafts";
import { runWriteTool } from "@/lib/server/ask/write-tools";
import { addManual, addWorkout } from "@/lib/server/repo/manual";
import { addWater } from "@/lib/server/repo/water";
import { mergeActivity, upsertBody, upsertSleep } from "@/lib/server/repo/metrics";
import { getGoal } from "@/lib/server/repo/goal";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { GET as getSessionApi } from "@/app/api/ask/sessions/[id]/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";
import { POST as confirm } from "@/app/api/ask/drafts/[id]/confirm/route";
import { POST as cancel } from "@/app/api/ask/drafts/[id]/cancel/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const OTHER = { userId: 8, username: "o", nickname: "O", role: "user" as const };

let f: Awaited<ReturnType<typeof startFakeToolbox>>;
let round = 0;
const req = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const rowsOf = async (table: string, userId = 7) => (await database().query<any[]>(`SELECT * FROM ${table} WHERE user_id = ?`, [userId]))[0];
const jd = (v: unknown) => (typeof v === "string" ? JSON.parse(v) : v) as Record<string, any>;

// 第 1 轮调用指定工具，第 2 轮给出正文（content 为空则不说话）
function toolThenSay(name: string, args: unknown, content: string) {
  return (body: any) => {
    round++;
    if (round === 1) return [JSON.stringify({ choices: [{ delta: { tool_calls: [{ index: 0, id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] } }] })];
    return content ? [JSON.stringify({ choices: [{ delta: { content } }] })] : [];
  };
}

beforeEach(async () => { await resetDb(); round = 0; });
afterEach(() => { f?.close(); });

describe("问答写入草稿", () => {
  it("propose_import 流式生成草稿，确认后按编辑结果落库", async () => {
    const rows = [
      { g: "weight", date: "2026-11-20", kg: 72.4 },
      { g: "weight", date: "2026-11-22", kg: 72.1 },
      { g: "workout", date: today(), kind: "跑步", minutes: 30, kcal: 300 },
    ];
    f = await startFakeToolbox({ users: { t: ME }, stream: toolThenSay("propose_import", { rows }, "整理好了，请在卡片里核对确认。") });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我导入这些数据" }), params(id))).text();
    expect(text).toContain("event: draft");
    expect(text).toContain("提取了：体重历史、运动");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    const drafts = messages[1].drafts;
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ kind: "import", status: "pending" });
    expect(drafts[0].ops).toHaveLength(3);
    // 确认前不落库
    expect(await rowsOf("weights")).toHaveLength(0);
    // 用户编辑：改一个体重值、删掉运动行
    const edited = [{ g: "weight", date: "2026-11-20", kg: 72.5 }, { g: "weight", date: "2026-11-22", kg: 72.1 }];
    const r = await confirm(req("t", "POST", { ops: edited }), params(drafts[0].id));
    expect(r.status).toBe(200);
    const weights = await rowsOf("weights");
    expect(weights.map((w: any) => Number(w.weight_kg)).sort()).toEqual([72.1, 72.5]);
    expect(await rowsOf("workouts")).toHaveLength(0);
    expect((await getDraft(7, drafts[0].id))!.status).toBe("confirmed");
    // 重复确认被拒
    expect((await confirm(req("t", "POST", { ops: edited }), params(drafts[0].id))).status).toBe(409);
    const after = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(after.messages[1].drafts[0].status).toBe("confirmed");
  });

  it("ask_user 提问存快捷选项，模型没说话时问题本身当回答", async () => {
    f = await startFakeToolbox({ users: { t: ME }, stream: toolThenSay("ask_user", { question: "昨天力量训练练了多久？", options: ["30 分钟", "45 分钟", "60 分钟"] }, "") });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我记一下昨天练了会儿胸" }), params(id))).text();
    expect(text).toContain("event: question");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[1].content).toBe("昨天力量训练练了多久？");
    expect(messages[1].opts).toEqual(["30 分钟", "45 分钟", "60 分钟"]);
  });

  it("取消草稿不落库；他人草稿 404；非法编辑 400 且保持待确认", async () => {
    f = await startFakeToolbox({ users: { t: ME, o: OTHER } });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const d1 = await createDraft(7, id, "import", parseOps([{ g: "water", date: today(), ml: 1500 }]));
    expect((await cancel(req("t", "POST"), params(d1))).status).toBe(200);
    expect(await rowsOf("water_logs")).toHaveLength(0);
    expect((await confirm(req("t", "POST"), params(d1))).status).toBe(409);
    const d2 = await createDraft(7, id, "import", parseOps([{ g: "water", date: today(), ml: 1500 }]));
    expect((await confirm(req("o", "POST"), params(d2))).status).toBe(404);
    expect((await confirm(req("t", "POST", { ops: [{ g: "water", date: "bad", ml: 1 }] }), params(d2))).status).toBe(400);
    expect((await getDraft(7, d2))!.status).toBe("pending");
    expect(await rowsOf("water_logs")).toHaveLength(0);
  });

  it("applyDraft 覆盖全部记录类型与删除", async () => {
    const mid = await addManual(7, { type: "bp", measuredAt: `${today()} 08:00`, v1: 128, v2: 82, context: null });
    const wid = await addWorkout(7, { date: today(), kind: "跑步", minutes: 30, kcal: 300 });
    const waterId = await addWater(7, today(), 800);
    await applyDraft(7, parseOps([
      { g: "weight", date: today(), kg: 71.6 },
      { g: "sleep", date: today(), totalMin: 440 },
      { g: "bp", date: today(), time: "20:30", sys: 125, dia: 80 },
      { g: "glucose", date: today(), value: 5.4, context: "空腹" },
      { g: "waist", date: today(), cm: 84 },
      { g: "water", date: today(), ml: 1800 },
      { g: "workout", date: today(), kind: "力量训练", minutes: 45, kcal: 270 },
      { g: "goal", targetWeight: 68, planDays: 90 },
      { g: "delete", target: "manual", id: mid, label: "血压" },
      { g: "delete", target: "workout", id: wid, label: "跑步" },
      { g: "delete", target: "water", id: waterId, label: "喝水" },
    ]));
    expect(await rowsOf("weights")).toHaveLength(1);
    expect(await rowsOf("sleeps")).toHaveLength(1);
    const manuals = await rowsOf("manual_metrics");
    // 旧血压被删，新导入的 20:30 血压保留
    expect(manuals.map((m: any) => m.type).sort()).toEqual(["bp", "glucose", "waist"]);
    expect(manuals.some((m: any) => m.id === mid)).toBe(false);
    expect(await rowsOf("water_logs")).toHaveLength(1);
    const workouts = await rowsOf("workouts");
    expect(workouts).toHaveLength(1);
    expect(workouts[0].kind).toBe("力量训练");
    expect(await getGoal(7)).toMatchObject({ targetWeight: 68, planDays: 90, startWeight: 71.6 });
  });

  it("propose_import 拒绝目标/删除操作；propose_delete 生成删除草稿", async () => {
    f = await startFakeToolbox({ users: { t: ME } });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    await expect(runWriteTool(7, id, "propose_import", JSON.stringify({ rows: [{ g: "goal", targetWeight: 68, planDays: 90 }] }))).rejects.toMatchObject({ status: 400 });
    const mid = await addManual(7, { type: "bp", measuredAt: `${today()} 08:00`, v1: 128, v2: 82, context: null });
    const w = await runWriteTool(7, id, "propose_delete", JSON.stringify({ rows: [{ target: "manual", id: mid, label: "128/82" }] }));
    expect(w.draft).toMatchObject({ kind: "delete" });
    expect((await confirm(req("t", "POST"), params(w.draft!.id))).status).toBe(200);
    expect(await rowsOf("manual_metrics")).toHaveLength(0);
  });

  it("activity/body 草稿确认后落库，与同日已导入数据合并且保留截图", async () => {
    const date = "2026-12-01";
    await mergeActivity(7, date, { steps: 6000, restingHr: 58 }, "/img/act.jpg");
    await upsertBody(7, date, `${date} 07:30`, { weightKg: 72.6, bodyFatPct: 22.4, muscleKg: 50.1 }, "/img/body.jpg");
    const rows = [{ g: "activity", date, steps: 9200, avgSpo2: 97 }, { g: "body", date, time: "08:10", bodyFatPct: 21.8, visceralFat: 9 }];
    f = await startFakeToolbox({ users: { t: ME }, stream: toolThenSay("propose_import", { rows }, "发现了这些数据，请在卡片里核对确认。") });
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "粘贴一段含步数和体脂的对话" }), params(id))).text();
    expect(text).toContain("提取了：日常活动、身体成分");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    const d = messages[1].drafts[0];
    expect((await confirm(req("t", "POST"), params(d.id))).status).toBe(200);
    const act = (await rowsOf("activities"))[0];
    expect(jd(act.data)).toMatchObject({ steps: 9200, restingHr: 58, avgSpo2: 97 });
    expect(act.image_path).toBe("/img/act.jpg");
    const body = (await rowsOf("body_compositions"))[0];
    expect(jd(body.data)).toMatchObject({ weightKg: 72.6, muscleKg: 50.1, bodyFatPct: 21.8, visceralFat: 9 });
    expect(body.image_path).toBe("/img/body.jpg");
    const [bt] = (await database().query<any[]>("SELECT DATE_FORMAT(measured_at, '%H:%i') AS t FROM body_compositions WHERE user_id = 7"))[0];
    expect(bt.t).toBe("08:10");
  });

  it("sleep 草稿只改总时长，保留已导入的分期详情和截图", async () => {
    const date = "2026-12-01";
    await upsertSleep(7, date, { totalMin: 400, deepMin: 90, lightMin: 210, avgHr: 55 }, "/img/sleep.jpg");
    await applyDraft(7, parseOps([{ g: "sleep", date, totalMin: 450 }]));
    const s = (await rowsOf("sleeps"))[0];
    expect(s.total_min).toBe(450);
    expect(jd(s.data)).toMatchObject({ totalMin: 450, deepMin: 90, lightMin: 210, avgHr: 55 });
    expect(s.image_path).toBe("/img/sleep.jpg");
  });

  it("activity/body 缺指标或超范围被拒", async () => {
    const date = "2026-12-01";
    expect(() => parseOps([{ g: "activity", date }])).toThrow();
    expect(() => parseOps([{ g: "body", date, time: "08:00" }])).toThrow();
    expect(() => parseOps([{ g: "body", date, weightKg: 500 }])).toThrow();
    expect(() => parseOps([{ g: "activity", date, steps: 8000 }])).not.toThrow();
  });

  it("weight/body 字段名混用自动归一化，不整批拒绝", () => {
    const ops = parseOps([
      { g: "weight", date: "2026-12-06", weightKg: 75.9 },
      { g: "body", date: "2026-12-07", kg: 75.6, bodyFatPct: 24.4 },
    ]);
    expect(ops[0]).toMatchObject({ g: "weight", kg: 75.9 });
    expect(ops[1]).toMatchObject({ g: "body", weightKg: 75.6, bodyFatPct: 24.4 });
  });
});
