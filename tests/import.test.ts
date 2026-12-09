import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { recognizeHealthImage, saveImport, importToOps } from "@/lib/server/import/health-image";
import { applyDraft } from "@/lib/server/ask/drafts";
import { workoutsBetween } from "@/lib/server/repo/manual";
import { saveImage } from "@/lib/server/storage";
import { latestWeight } from "@/lib/server/repo/weights";
import { activityOfDay, latestBody, sleepSeries } from "@/lib/server/repo/metrics";
import { POST as recognizeRoute } from "@/app/api/import/recognize/route";
import fs from "node:fs";
import path from "node:path";

const jpg = () => new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" });
let close: () => Promise<void>;
beforeEach(resetDb);
afterEach(() => close());

describe("健康数据导入", () => {
  it("多段上传：逐段保存，同一条消息按顺序附上全部分段，imagePath 用第一段", async () => {
    const seen: any[] = [];
    const tb = await startFakeToolbox({
      users: { z: { userId: 7, username: "zm", nickname: "张明", role: "user" as const } },
      chat: (body) => { seen.push(body); return { content: JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { totalMin: 538 } }) }; },
    });
    close = tb.close;
    const form = new FormData();
    form.append("image", jpg(), "a.jpg");
    form.append("image", jpg(), "b.jpg");
    form.append("image", jpg(), "c.jpg");
    const res = await recognizeRoute(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=z" }, body: form }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.imagePath).toBeTruthy();
    const content = seen[0].messages[0].content as Array<{ type: string; text?: string; image_url?: { url: string } }>;
    const images = content.filter((c) => c.type === "image_url");
    expect(images).toHaveLength(3);
    // 多图时先说明可能是长截图分段或同一餐多张照片，再按「第 N 段：」+ 图片的顺序排列
    expect(content[0]).toMatchObject({ type: "text" });
    expect(content[1]).toMatchObject({ type: "text", text: "下面 3 张图可能是同一张长截图从上到下切成的 3 段（相邻两段有约 80 像素重叠，重叠处的同一个数值只算一次），也可能是同一餐的 3 张不同角度照片（这种情况输出 meal）。" });
    expect(content.slice(2)).toEqual([
      { type: "text", text: "第 1 段：" }, { type: "image_url", image_url: { url: expect.any(String) } },
      { type: "text", text: "第 2 段：" }, { type: "image_url", image_url: { url: expect.any(String) } },
      { type: "text", text: "第 3 段：" }, { type: "image_url", image_url: { url: expect.any(String) } },
    ]);
    // imagePath 指向已保存的第一段文件
    expect(fs.existsSync(path.resolve(process.env.UPLOAD_DIR!, body.imagePath))).toBe(true);
  });

  it("额度用完、识别失败、上游出错时都返回 imagePath", async () => {
    const ZM = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
    const post = () => { const f = new FormData(); f.append("image", jpg(), "a.jpg"); return recognizeRoute(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=z" }, body: f })); };
    close = (await startFakeToolbox({ users: { z: ZM }, chat: () => ({ status: 429, code: "GLOBAL_BUDGET_EXCEEDED" }) })).close;
    let r = await post();
    expect(r.status).toBe(429);
    expect((await r.json()).imagePath).toBeTruthy();
    await close();
    close = (await startFakeToolbox({ users: { z: ZM }, chat: () => ({ status: 500, code: "X" }) })).close;
    r = await post();
    expect(r.status).toBe(502);
    expect((await r.json()).imagePath).toBeTruthy();
    await close();
    close = (await startFakeToolbox({ users: { z: ZM }, chat: () => ({ content: JSON.stringify({ type: "unknown" }) }) })).close;
    r = await post();
    expect(r.status).toBe(422);
    expect((await r.json()).imagePath).toBeTruthy();
  });

  it("识别体重报告并入库（体重 + 身体成分）", async () => {
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ type: "weight_report", measuredAt: "2026-11-28 12:47", fields: { weightKg: 75.6, bmi: 26.2, bodyFatPct: 24.4, bodyScore: 80, muscleKg: 54.3, visceralFat: 11, bmrKcal: 1606, bodyAge: 24, heartRate: 87 } }) }) })).close;
    const path = await saveImage(7, jpg());
    const r = await recognizeHealthImage(7, path);
    expect(r[0]!.type).toBe("weight_report");
    await saveImport(7, { ...r[0]!, imagePath: path });
    expect(await latestWeight(7)).toEqual({ date: "2026-11-28", kg: 75.6 });
    expect((await latestBody(7))?.data).toMatchObject({ bodyFatPct: 24.4, bmrKcal: 1606 });
  });

  it("睡眠与心率页入库", async () => {
    close = (await startFakeToolbox({})).close;
    await saveImport(7, { type: "sleep", date: "2026-11-28", fields: { totalMin: 538, score: 81, bedTime: "03:07", wakeTime: "12:09", deepMin: 102 }, imagePath: "7/s.jpg" });
    await saveImport(7, { type: "heart", date: "2026-11-28", fields: { restingHr: 61, avgSpo2: 95 }, imagePath: "7/h.jpg" });
    expect((await sleepSeries(7, "2026-11-28", "2026-11-28"))[0]).toMatchObject({ totalMin: 538, deepMin: 102 });
    expect(await activityOfDay(7, "2026-11-28")).toEqual({ restingHr: 61, avgSpo2: 95 });
  });

  it("单张图：只附一张图，没有分段说明", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({ chat: (body) => { seen.push(body); return { content: JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { totalMin: 538 } }) }; } })).close;
    await recognizeHealthImage(7, await saveImage(7, jpg()));
    const content = seen[0].messages[0].content as Array<{ type: string; text?: string }>;
    expect(content).toHaveLength(2);
    expect(content.filter((c) => c.type === "text").map((c) => c.text).join("\n")).not.toContain("长截图");
  });

  it("认不出或缺必填字段抛 NOT_RECOGNIZED", async () => {
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ type: "unknown" }) }) })).close;
    await expect(recognizeHealthImage(7, await saveImage(7, jpg()))).rejects.toMatchObject({ code: "NOT_RECOGNIZED" });
    await close();
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { score: 81 } }) }) })).close;
    await expect(recognizeHealthImage(7, await saveImage(7, jpg()))).rejects.toMatchObject({ code: "NOT_RECOGNIZED" });
  });

  it("模型回显提示词等坏输出时换下一个视觉模型重试", async () => {
    const seen: any[] = [];
    let n = 0;
    close = (await startFakeToolbox({
      models: { vision: [{ model: "m1", label: "M1", isDefault: true }, { model: "m2", label: "M2", isDefault: false }] },
      chat: (body) => { seen.push(body); return { content: ++n === 1
        ? JSON.stringify([{ from: "system", text: "识别这张健康类 App 页面…" }, { from: "human", text: "<image>" }])
        : JSON.stringify({ type: "sleep", date: "2026-11-28", fields: { totalMin: 538 } }) }; },
    })).close;
    const r = await recognizeHealthImage(7, await saveImage(7, jpg()));
    expect(r[0]!.type).toBe("sleep");
    expect(seen).toHaveLength(2);
    expect(seen[1].model).toBe("m1");
  });

  it("列表页输出 JSON 数组：多条记录全部返回，个别字段不合格的跳过", async () => {
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify([
      { type: "sleep", date: "2026-12-01", fields: { totalMin: 479, score: 70 } },
      { type: "sleep", date: "2026-12-02", fields: { score: 70 } },
      { type: "sleep", date: "2026-12-03", fields: { totalMin: 485, score: 84 } },
    ]) }) })).close;
    const r = await recognizeHealthImage(7, await saveImage(7, jpg()));
    expect(r).toHaveLength(2);
    expect(r.map((x) => (x as { date: string }).date)).toEqual(["2026-12-01", "2026-12-03"]);
  });

  it("识别路由返回 results 数组", async () => {
    close = (await startFakeToolbox({ users: { z: { userId: 7, username: "zm", nickname: "张明", role: "user" as const } }, chat: () => ({ content: JSON.stringify([
      { type: "workout", date: "2026-12-01", kind: "跑步", minutes: 54, kcal: 331 },
      { type: "workout", date: "2026-12-03", kind: "力量训练", minutes: 9, kcal: 28 },
    ]) }) })).close;
    const f = new FormData(); f.append("image", jpg(), "a.jpg");
    const res = await recognizeRoute(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=z" }, body: f }));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body.results).toHaveLength(2);
    expect(body.results[0]).toMatchObject({ type: "workout", kind: "跑步" });
  });

  it("真实模型输出：运动列表数组逐条保留（含游泳百米配速、四段心率区间）", async () => {
    const raw = fs.readFileSync(new URL("./fixtures/workout-list.json", import.meta.url), "utf8");
    close = (await startFakeToolbox({ chat: () => ({ content: raw }) })).close;
    const r = await recognizeHealthImage(7, await saveImage(7, jpg()));
    expect(r).toHaveLength(5);
    expect(r.map((x) => (x as { kind: string }).kind)).toEqual(["力量训练", "跑步", "游泳", "力量训练", "跑步"]);
    const swim = r[2] as { detail?: { pace?: { per: string }; swim?: { stroke: string } } };
    expect(swim.detail?.pace?.per).toBe("100米");
    expect(swim.detail?.swim?.stroke).toBe("蛙泳");
  });

  it("运动列表行只有距离/千卡没有时长：minutes/kcal 可选，确认入库补 0 不编造", async () => {
    close = (await startFakeToolbox({ chat: () => ({ content: JSON.stringify([
      { type: "workout", date: "2026-12-01", kind: "跑步", detail: { name: "室内跑步", main: { v: "5.0", u: "公里" } } },
      { type: "workout", date: "2026-12-02", kind: "力量训练", kcal: 50, detail: { name: "哑铃训练" } },
    ]) }) })).close;
    const r = await recognizeHealthImage(7, await saveImage(7, jpg()));
    expect(r).toHaveLength(2);
    const ops = r.flatMap(importToOps);
    expect(ops[0]).toMatchObject({ g: "workout", kind: "跑步" });
    expect(ops[0]).not.toHaveProperty("minutes");
    expect(ops[1]).toMatchObject({ g: "workout", kcal: 50 });
    await applyDraft(7, ops);
    const rows = await workoutsBetween(7, "2026-12-01", "2026-12-02");
    expect(rows.map((w) => [w.minutes, w.kcal])).toEqual([[0, 0], [0, 50]]);
  });

  it("真实模型输出：不带 type 的体重记录数组归一为 weight_history", async () => {
    const raw = fs.readFileSync(new URL("./fixtures/weight-records.json", import.meta.url), "utf8");
    close = (await startFakeToolbox({ chat: () => ({ content: raw }) })).close;
    const r = await recognizeHealthImage(7, await saveImage(7, jpg()));
    expect(r).toHaveLength(1);
    expect(r[0]!.type).toBe("weight_history");
    expect((r[0] as { records: unknown[] }).records).toHaveLength(6);
  });

  it("模型明确判 unknown 时不换模型重试", async () => {
    let n = 0;
    close = (await startFakeToolbox({
      models: { vision: [{ model: "m1", label: "M1", isDefault: true }, { model: "m2", label: "M2", isDefault: false }] },
      chat: () => { n++; return { content: JSON.stringify({ type: "unknown" }) }; },
    })).close;
    await expect(recognizeHealthImage(7, await saveImage(7, jpg()))).rejects.toMatchObject({ code: "NOT_RECOGNIZED" });
    expect(n).toBe(1);
  });
});
