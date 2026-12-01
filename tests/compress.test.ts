import { describe, expect, it } from "vitest";
import { fitWidth, fitLongImage, sliceSegments, MAX_SLICE_HEIGHT } from "@/components/compress";

describe("长图压缩与切段", () => {
  it("按宽度压缩：宽度不超过 1080，高度不限", () => {
    expect(fitWidth(2160, 10800, 1080)).toEqual({ width: 1080, height: 5400 });
    expect(fitWidth(800, 2000, 1080)).toEqual({ width: 800, height: 2000 });
  });

  it("高度不超过 2400 时只有一段；超过时按 2400 切且相邻重叠 80", () => {
    expect(sliceSegments(1080, 2400)).toEqual([{ y: 0, height: 2400 }]);
    expect(sliceSegments(1080, 5400)).toEqual([{ y: 0, height: 2400 }, { y: 2320, height: 2400 }, { y: 4640, height: 760 }]);
    // 最后一段不足重叠高度时并入前一段，不产生过小的碎片
    expect(sliceSegments(1080, 4750)).toEqual([{ y: 0, height: 2400 }, { y: 2320, height: 2430 }]);
  });

  it("最多 8 段", () => {
    expect(sliceSegments(1080, 100000)).toHaveLength(8);
  });

  it("按宽度缩放后高度超过 8 段上限时继续等比缩小，8 段正好覆盖全图", () => {
    const r = fitLongImage(1080, 30000, 1080);
    expect(r.height).toBe(MAX_SLICE_HEIGHT);
    expect(r.width).toBe(Math.round((1080 * MAX_SLICE_HEIGHT) / 30000));
    const segs = sliceSegments(r.width, r.height);
    expect(segs).toHaveLength(8);
    const last = segs.at(-1)!;
    expect(last.y + last.height).toBe(r.height);
  });

  it("高度不超过上限时与按宽度缩放一致", () => {
    expect(fitLongImage(2160, 10800, 1080)).toEqual(fitWidth(2160, 10800, 1080));
    expect(fitLongImage(800, 2000, 1080)).toEqual({ width: 800, height: 2000 });
  });
});
