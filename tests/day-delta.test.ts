import { describe, expect, it } from "vitest";
import { dayDelta } from "@/lib/calc/delta";

describe("指标与昨日对比", () => {
  it("前一天有记录时标较昨日并带方向", () => {
    expect(dayDelta(70.2, 70.5, "2026-12-09", "2026-12-08")).toEqual({ arrow: "↓", text: "0.3", label: "较昨日" });
    expect(dayDelta(8200, 6100, "2026-12-09", "2026-12-08", 0)).toEqual({ arrow: "↑", text: "2,100", label: "较昨日" });
  });
  it("间隔多天时标具体日期", () => {
    expect(dayDelta(70, 71, "2026-12-09", "2026-12-05")?.label).toBe("较12月5日");
  });
  it("持平时箭头为→", () => {
    expect(dayDelta(70, 70, "2026-12-09", "2026-12-08")?.arrow).toBe("→");
  });
  it("没有上一条记录时不显示", () => {
    expect(dayDelta(70, undefined, "2026-12-09", undefined)).toBeNull();
    expect(dayDelta(70, null, "2026-12-09", null)).toBeNull();
  });
});
