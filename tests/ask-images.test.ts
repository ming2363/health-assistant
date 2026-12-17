import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { database } from "@/lib/server/db";
import { saveImage } from "@/lib/server/storage";
import { importToOps, type ImportResult } from "@/lib/server/import/health-image";
import { applyDraft, parseOps } from "@/lib/server/ask/drafts";
import { latestWeight } from "@/lib/server/repo/weights";
import { latestBody, sleepSeries } from "@/lib/server/repo/metrics";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { GET as getSessionApi } from "@/app/api/ask/sessions/[id]/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";
import { POST as upload } from "@/app/api/ask/images/route";
import { MARK } from "@/lib/server/recognize/split";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
const req = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const rowsOf = async (table: string, userId = 7) => (await database().query<any[]>(`SELECT * FROM ${table} WHERE user_id = ?`, [userId]))[0];

let close: () => Promise<void>;
beforeEach(resetDb);
afterEach(() => close?.());

describe("识别结果转草稿操作", () => {
  it("体重报告 → 体重历史 + 身体成分两条操作，落库与导入页一致", async () => {
    close = (await startFakeToolbox({})).close;
    const r: ImportResult = { type: "weight_report", measuredAt: "2026-11-28 12:47", fields: { weightKg: 75.6, bmi: 26.2, bodyFatPct: 24.4 } };
    const ops = parseOps(importToOps(r));
    expect(ops.map((o) => o.g)).toEqual(["weight", "body"]);
    await applyDraft(7, ops);
    expect(await latestWeight(7)).toEqual({ date: "2026-11-28", kg: 75.6 });
    expect((await latestBody(7))?.data).toMatchObject({ bodyFatPct: 24.4 });
  });

  it("睡眠详情字段完整保留并落库", async () => {
    close = (await startFakeToolbox({})).close;
    const r: ImportResult = { type: "sleep", date: "2026-11-28", fields: { totalMin: 538, score: 81, bedTime: "03:07", wakeTime: "12:09", deepMin: 102, avgHr: 58 } };
    const ops = parseOps(importToOps(r));
    await applyDraft(7, ops);
    expect((await sleepSeries(7, "2026-11-28", "2026-11-28"))[0]).toMatchObject({ totalMin: 538, deepMin: 102, score: 81 });
  });

  it("运动详情（含逐点曲线）随草稿落库", async () => {
    close = (await startFakeToolbox({})).close;
    const r: ImportResult = { type: "workout", date: "2026-11-28", kind: "跑步", minutes: 32, kcal: 310, detail: { name: "户外跑步", hr: { avg: 152, max: 178 }, series: { hr: [120, 150, 170] } } };
    const ops = parseOps(importToOps(r));
    await applyDraft(7, ops);
    const w = (await rowsOf("workouts"))[0];
    const detail = typeof w.detail === "string" ? JSON.parse(w.detail) : w.detail;
    expect(detail).toMatchObject({ name: "户外跑步", series: { hr: [120, 150, 170] } });
  });
});

describe("问答带图提问", () => {
  it("附图先识别生成草稿，图片路径随消息保存，识别结果交给文字模型", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { totalMin: 538, deepMin: 102 } }) }),
      stream: (body) => { seen.push(body); return [JSON.stringify({ choices: [{ delta: { content: "昨晚睡了 8 小时 58 分，深睡偏少。" } }] })]; },
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "看看我昨晚的睡眠", images: [p] }), params(id))).text();
    expect(text).toContain("event: draft");
    expect(text).toContain("提取了：睡眠");
    // 文字模型收到的用户消息附带识别结果、防重复提示与用户身体信息
    const userMsg = seen[0].messages.at(-1).content as string;
    expect(userMsg).toContain("totalMin");
    expect(userMsg).toContain("不要再调用 propose_import");
    expect(userMsg).toContain("用户身体信息与目标");
    expect(userMsg).toContain("先结合这些信息分析");
    // 近期趋势随上下文注入，且要求任何类型的记录都先客观分析
    expect(userMsg).toContain("weight30");
    expect(userMsg).toContain("sleep7");
    expect(userMsg).toContain("都必须先给出一段客观分析");
    expect(userMsg).toContain("逐项展开");
    expect(userMsg).toContain("不谄媚不迎合");
    // 历史里用户消息带图片
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[0].images).toEqual([p]);
    expect(messages[1].drafts).toHaveLength(1);
  });

  it("识别不出数据时不生成草稿，模型收到说明后继续回答", async () => {
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify({ type: "unknown" }) }),
      stream: () => [JSON.stringify({ choices: [{ delta: { content: "图片里没看到健康数据。" } }] })],
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "这是什么", images: [p] }), params(id))).text();
    expect(text).toContain("图片未识别到健康数据");
    expect(text).not.toContain("event: draft");
    expect(text).toContain("event: done");
  });

  it("识别不出指标但视觉模型给出图片描述时，描述交给文字模型围绕图片作答", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify({ type: "unknown", desc: "一盒插着吸管的纯牛奶" }) }),
      stream: (body) => { seen.push(body); return [JSON.stringify({ choices: [{ delta: { content: "这是一盒纯牛奶。" } }] })]; },
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我识别图片里的健康数据", images: [p] }), params(id))).text();
    expect(text).toContain("图片未识别到健康数据");
    expect(text).not.toContain("event: draft");
    const userMsg = seen[0].messages.at(-1).content as string;
    expect(userMsg).toContain("图片内容：一盒插着吸管的纯牛奶");
    expect(userMsg).toContain("围绕图片实际内容回答");
    expect(userMsg).toContain("不要转述用户没有问的历史记录");
  });

  it("拒绝引用他人图片路径；上传接口限 6 张", async () => {
    close = (await startFakeToolbox({ users: { t: ME } })).close;
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const r = await ask(req("t", "POST", { text: "x", images: ["8/2026/11/a.jpg"] }), params(id));
    expect(r.status).toBe(400);
    const fd = new FormData();
    for (let i = 0; i < 7; i++) fd.append("image", jpg(), "a.jpg");
    expect((await upload(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: fd }))).status).toBe(400);
    const ok = new FormData();
    ok.append("image", jpg(), "a.jpg");
    const up = await (await upload(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: ok }))).json();
    expect(up.paths[0]).toMatch(/^7\//);
  });

  it("餐食照片等识别完成后结合身体信息分析，回答附确认入口链接", async () => {
    const seen: any[] = [];
    const R1 = { items: [{ name: "米饭", kind: "food", grams: 150, gramsBasis: "约一碗", kcalPer100g: 116, proteinPer100g: 2.6, carbPer100g: 25.9, fatPer100g: 0.3, confidence: 0.9, dishId: null }] };
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: (body) => ({ content: JSON.stringify(JSON.stringify(body.messages).includes("请为每种食物选定数据来源") ? { items: [] } : { type: "meal" }) }),
      stream: (body) => {
        // 管线看图轮的消息是多模态数组；文字回答轮是字符串
        if (Array.isArray(body.messages.at(-1).content)) return [JSON.stringify({ choices: [{ delta: { content: `一碗米饭。\n${MARK}\n${JSON.stringify(R1)}` } }] })];
        seen.push(body);
        return [JSON.stringify({ choices: [{ delta: { content: "这碗米饭约 174 千卡，占今日预算不多，点下方链接确认这一餐。" } }] })];
      },
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我识别并记录图片内容", images: [p] }), params(id))).text();
    expect(text).toContain("识别餐食内容…");
    expect(text).toContain("餐食识别完成");
    expect(text).toContain("去确认这一餐");
    expect(text).not.toContain("event: draft");
    // 文字模型收到食物清单、营养合计与用户身体信息，且要求先分析再提示确认
    const userMsg = seen[0].messages.at(-1).content as string;
    expect(userMsg).toContain("米饭");
    expect(userMsg).toContain("totals");
    expect(userMsg).toContain("用户身体信息与目标");
    expect(userMsg).toContain("最后再提醒用户核对确认记录");
    const meals = await rowsOf("meals");
    expect(meals).toHaveLength(1);
    expect(meals[0].photo_path).toBe(p);
    expect(meals[0].status).toBe("pending_confirm");
    expect(text).toContain(`/meal?id=${meals[0].id}`);
  });

  it("餐食识别失败时如实告知并保留重试入口", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify({ type: "meal" }) }),
      stream: (body) => {
        if (Array.isArray(body.messages.at(-1).content)) return [JSON.stringify({ choices: [{ delta: { content: "图片看不清。" } }] })];
        seen.push(body);
        return [JSON.stringify({ choices: [{ delta: { content: "这张餐食照片没识别成功，可以点下方链接重试。" } }] })];
      },
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我识别并记录图片内容", images: [p] }), params(id))).text();
    expect(text).toContain("餐食识别失败");
    expect(text).toContain("去确认这一餐");
    const userMsg = seen[0].messages.at(-1).content as string;
    expect(userMsg).toContain("不要编造食物清单");
    expect(userMsg).not.toContain("用户身体信息与目标");
    expect((await rowsOf("meals"))[0].status).toBe("failed");
    expect(text).toContain("event: done");
  });

  it("多张不同运动截图逐张识别，合并成一个草稿里的多条运动记录", async () => {
    let n = 0;
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify(++n === 1
        ? { type: "workout", date: "2026-12-08", kind: "跑步", minutes: 32, kcal: 310 }
        : { type: "workout", date: "2026-12-08", kind: "力量训练", minutes: 40, kcal: 220 }) }),
      stream: () => [JSON.stringify({ choices: [{ delta: { content: "下午跑步 32 分钟、力量训练 40 分钟，已生成草稿。" } }] })],
    })).close;
    const p1 = await saveImage(7, jpg());
    const p2 = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我识别并记录图片内容", images: [p1, p2] }), params(id))).text();
    expect(text).toContain("提取了：运动");
    expect(text).not.toContain("未识别到健康数据");
    const draftLine = text.split("\n").find((l) => l.startsWith("data: ") && l.includes('"kind":"import"'));
    const draft = JSON.parse(draftLine!.slice(6));
    expect(draft.ops).toHaveLength(2);
    expect(draft.ops.map((o: any) => o.kind).sort()).toEqual(["力量训练", "跑步"]);
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[1].drafts).toHaveLength(1);
  });

  it("部分图片识别失败时，成功的照常出草稿并提示失败张数", async () => {
    let n = 0;
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify(++n === 1 ? { type: "workout", date: "2026-12-08", kind: "跑步", minutes: 32, kcal: 310 } : { type: "unknown" }) }),
      stream: () => [JSON.stringify({ choices: [{ delta: { content: "跑步记录已生成草稿，另一张没识别到数据。" } }] })],
    })).close;
    const p1 = await saveImage(7, jpg());
    const p2 = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我识别并记录图片内容", images: [p1, p2] }), params(id))).text();
    expect(text).toContain("event: draft");
    expect(text).toContain("1 张图片未识别到健康数据");
    expect(text).toContain("event: done");
  });

  it("重试沿用原消息的图片重新识别，不重复落库用户消息", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { totalMin: 538 } }) }),
      stream: (body) => { seen.push(body); return [JSON.stringify({ choices: [{ delta: { content: "睡了 8 小时 58 分。" } }] })]; },
      // 首轮三次流式全失败（换模型也用尽），模拟「没有答完」
      streamStatus: (_b, n) => (n <= 3 ? 500 : undefined),
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const first = await (await ask(req("t", "POST", { text: "看看睡眠", images: [p] }), params(id))).text();
    expect(first).toContain("event: error");
    const text = await (await ask(req("t", "POST", { text: "看看睡眠", images: [p], retry: true }), params(id))).text();
    expect(text).toContain("event: draft");
    expect(text).toContain("event: done");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages.filter((m: any) => m.role === "user")).toHaveLength(1);
    expect(messages[0].images).toEqual([p]);
    // 重试那轮文字模型的历史里不再出现重复的裸提问
    const retryMsgs = seen.at(-1).messages as Array<{ role: string; content: string }>;
    expect(retryMsgs.filter((m) => m.role === "user" && m.content === "看看睡眠")).toHaveLength(0);
  });

  it("单张列表截图识别出多条记录时合并进一个草稿", async () => {
    close = (await startFakeToolbox({
      users: { t: ME },
      chat: () => ({ content: JSON.stringify([
        { type: "workout", date: "2026-12-08", kind: "跑步", minutes: 32, kcal: 310 },
        { type: "workout", date: "2026-12-08", kind: "力量训练", minutes: 40, kcal: 220 },
      ]) }),
      stream: () => [JSON.stringify({ choices: [{ delta: { content: "跑步和力量训练都整理好了。" } }] })],
    })).close;
    const p = await saveImage(7, jpg());
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我识别并记录图片内容", images: [p] }), params(id))).text();
    const draftLine = text.split("\n").find((l) => l.startsWith("data: ") && l.includes('"kind":"import"'));
    const draft = JSON.parse(draftLine!.slice(6));
    expect(draft.ops).toHaveLength(2);
    expect(draft.ops.map((o: any) => o.kind).sort()).toEqual(["力量训练", "跑步"]);
  });
});
