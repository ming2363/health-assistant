import { describe, expect, it } from "vitest";
import { dateTicks } from "@/components/LineChart";

// 时间轴刻度：≤7 天逐日、≤31 天取 6 个、更长逐月
describe("dateTicks", () => {
  it("周视图逐日 7 个刻度", () => {
    const t = dateTicks("2026-12-02", "2026-12-08");
    expect(t).toHaveLength(7);
    expect(t[0]!.label).toBe("12/2");
    expect(t.at(-1)!.label).toBe("12/8");
  });
  it("月视图取 6 个刻度", () => {
    expect(dateTicks("2026-11-09", "2026-12-08")).toHaveLength(6);
  });
  it("年视图逐月 12 个刻度", () => {
    const t = dateTicks("2026-01-01", "2026-12-31");
    expect(t).toHaveLength(12);
    expect(t[0]!.label).toBe("1月");
    expect(t.at(-1)!.label).toBe("12月");
  });
});
