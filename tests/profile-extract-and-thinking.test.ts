import { describe, expect, it } from "vitest";
import { countExtractedFields, sanitizeExtractedProfile } from "@/lib/server/profile-extract";
import { ImportResult, normalizeRawImport } from "@/lib/server/import/health-image";
import { thinkingExtra } from "@/lib/server/ask/run";
import { parseSse } from "@/lib/server/ask/sse";

describe("normalizeRawImport 健康数据截图容错", () => {
  it("缺少 measuredAt 且包含 null 字段时自动补今天并剔除 null", () => {
    const parsed = ImportResult.parse(normalizeRawImport({
      type: "weight_report",
      fields: { weightKg: 75.5, bmi: 26.1, bodyFatPct: null },
    }, "2026-12-05"));
    expect(parsed).toEqual({
      type: "weight_report",
      measuredAt: "2026-12-05 00:00",
      fields: { weightKg: 75.5, bmi: 26.1 },
    });
  });
});

describe("sanitizeExtractedProfile 个人档案字段清洗", () => {
  it("归一化性别、年龄推算生日、身高米转厘米与活动量", () => {
    const out = sanitizeExtractedProfile({
      sex: "男",
      age: 30,
      heightCm: 1.78,
      weight: 76.45,
      activity: "轻度运动",
      targetWeight: 70,
      planDays: 90,
      kcalOverride: 1800,
      waterOverride: 2200,
    }, "2026-12-05");
    expect(out).toEqual({
      sex: "male",
      birthday: "1996-01-01",
      heightCm: 178,
      weight: 76.5,
      activity: 1.375,
      targetWeight: 70,
      planDays: 90,
      kcalOverride: 1800,
      waterOverride: 2200,
    });
    expect(countExtractedFields(out)).toBe(9);
  });

  it("过滤越界值和缺失项", () => {
    const out = sanitizeExtractedProfile({
      sex: "未知",
      birthday: "1992-05",
      heightCm: 500,
      weight: 10,
      targetWeight: 65,
    }, "2026-12-05");
    expect(out.sex).toBeNull();
    expect(out.birthday).toBe("1992-05-01");
    expect(out.heightCm).toBeNull();
    expect(out.weight).toBeNull();
    expect(out.targetWeight).toBe(65);
    expect(countExtractedFields(out)).toBe(2);
  });
});

describe("问答思考程度与流式解析", () => {
  it("thinkingExtra 正确映射四个档位", () => {
    expect(thinkingExtra("off")).toEqual({ enable_thinking: false });
    expect(thinkingExtra("low")).toEqual({ enable_thinking: true, reasoning_effort: "low" });
    expect(thinkingExtra("medium")).toEqual({ enable_thinking: true, reasoning_effort: "medium" });
    expect(thinkingExtra("high")).toEqual({ enable_thinking: true, reasoning_effort: "high" });
  });

  it("parseSse 区分 reasoning_content 与正文 content", async () => {
    const enc = new TextEncoder();
    const stream = new ReadableStream<Uint8Array>({
      start(ctrl) {
        ctrl.enqueue(enc.encode('data: {"choices":[{"delta":{"reasoning_content":"先分析数据"}}]}\n\n'));
        ctrl.enqueue(enc.encode('data: {"choices":[{"delta":{"content":"建议早睡"}}]}\n\n'));
        ctrl.enqueue(enc.encode("data: [DONE]\n\n"));
        ctrl.close();
      },
    });
    const chunks = [];
    for await (const c of parseSse(stream)) chunks.push(c);
    expect(chunks[0]?.reasoning).toBe("先分析数据");
    expect(chunks[1]?.content).toBe("建议早睡");
  });

  it("normalizeRawImport 兼容缺 measuredAt 与 null 字段", () => {
    const parsed = ImportResult.parse(normalizeRawImport({
      type: "weight_report",
      fields: { weightKg: 75.5, bmi: 26.1, bodyFatPct: null },
    }, "2026-12-05"));
    expect(parsed).toEqual({
      type: "weight_report",
      measuredAt: "2026-12-05 00:00",
      fields: { weightKg: 75.5, bmi: 26.1 },
    });
  });

  it("normalizeRawImport 支持 weight_history 多格式日期、跨年推断与同日去重", () => {
    const parsed = ImportResult.parse(normalizeRawImport({
      type: "weight_history",
      records: [
        { date: "11月28日", weightKg: "76.4", bodyFatPct: 24.5 },
        { date: "2026/12/1", time: "08:15", weightKg: 76.0 },
        { date: "2026-12-01", time: "21:10", weightKg: 75.8, bmi: 26.2 },
        { date: "12月20日", weightKg: 79.1 }, // 晚于 12-05，自动推为去年 2025-12-20
        { date: "invalid", weightKg: 70 },
        { date: "2026-12-02", weightKg: 5 }, // 越界过滤
      ],
    }, "2026-12-05"));
    expect(parsed).toEqual({
      type: "weight_history",
      records: [
        { date: "2026-12-01", time: "21:10", weightKg: 75.8, bmi: 26.2 },
        { date: "2026-11-28", weightKg: 76.4, bodyFatPct: 24.5 },
        { date: "2025-12-20", weightKg: 79.1 },
      ],
    });
  });
});
