import { describe, expect, it } from "vitest";
import { dayBars, inRange, kindShare, monthBars, periodOf, stats, streak } from "@/lib/calc/workout-stats";

const r = (date: string, kind = "跑步", minutes = 30, kcal = 300) => ({ date, kind, minutes, kcal });

describe("periodOf", () => {
  it("周一起算自然周，上一期为上周一到上周日", () => {
    const p = periodOf("week", "2026-12-09"); // 周三
    expect(p.from).toBe("2026-12-07");
    expect(p.to).toBe("2026-12-09");
    expect(p.prevFrom).toBe("2026-11-30");
    expect(p.prevTo).toBe("2026-12-06");
  });
  it("周一当天本期只有一天", () => {
    expect(periodOf("week", "2026-12-07").from).toBe("2026-12-07");
  });
  it("自然月跨年回退", () => {
    const p = periodOf("month", "2026-01-15");
    expect(p.from).toBe("2026-01-01");
    expect(p.prevFrom).toBe("2025-12-01");
    expect(p.prevTo).toBe("2025-12-31");
  });
  it("自然年上一期为去年全年", () => {
    const p = periodOf("year", "2026-12-09");
    expect(p.from).toBe("2026-01-01");
    expect(p.prevFrom).toBe("2025-01-01");
    expect(p.prevTo).toBe("2025-12-31");
  });
});

describe("stats / inRange", () => {
  it("按日期闭区间过滤并汇总，活跃天数去重", () => {
    const rows = [r("2026-12-07"), r("2026-12-07", "瑜伽", 20, 100), r("2026-12-09"), r("2026-11-30")];
    const cur = inRange(rows, "2026-12-07", "2026-12-09");
    expect(stats(cur)).toEqual({ count: 3, minutes: 80, kcal: 700, activeDays: 2 });
  });
  it("空列表全零", () => {
    expect(stats([])).toEqual({ count: 0, minutes: 0, kcal: 0, activeDays: 0 });
  });
});

describe("streak", () => {
  it("今天有记录从今天往回数", () => {
    expect(streak([r("2026-12-07"), r("2026-12-08"), r("2026-12-09")], "2026-12-09")).toBe(3);
  });
  it("今天没练从昨天往回数", () => {
    expect(streak([r("2026-12-07"), r("2026-12-08")], "2026-12-09")).toBe(2);
  });
  it("昨天也没练归零", () => {
    expect(streak([r("2026-12-06")], "2026-12-09")).toBe(0);
  });
  it("中断即止", () => {
    expect(streak([r("2026-12-05"), r("2026-12-07"), r("2026-12-08"), r("2026-12-09")], "2026-12-09")).toBe(3);
  });
});

describe("kindShare / dayBars / monthBars", () => {
  it("类型按时长降序并算占比", () => {
    const s = kindShare([r("2026-12-07", "跑步", 60), r("2026-12-08", "瑜伽", 20)]);
    expect(s[0]).toEqual({ kind: "跑步", minutes: 60, pct: 75 });
    expect(s[1]).toEqual({ kind: "瑜伽", minutes: 20, pct: 25 });
  });
  it("同日多条合并，按日期排序", () => {
    const b = dayBars([r("2026-12-09"), r("2026-12-07", "瑜伽", 20), r("2026-12-07")]);
    expect(b).toEqual([{ date: "2026-12-07", y: 50 }, { date: "2026-12-09", y: 30 }]);
  });
  it("月聚合 date 为月初", () => {
    const b = monthBars([r("2026-11-05"), r("2026-12-01"), r("2026-12-20", "骑行", 40)]);
    expect(b).toEqual([{ date: "2026-11-01", y: 30 }, { date: "2026-12-01", y: 70 }]);
  });
});
