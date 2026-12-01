import { describe, expect, it } from "vitest";
import { plainText } from "@/lib/calc/plainText";

describe("问答回答去 Markdown 标记", () => {
  it("去掉加粗、斜体、标题与列表符，保留换行", () => {
    expect(plainText("## 近 7 天\n\n**平均睡** 7 小时，__深睡__ 偏少。\n- 第一条\n* 第二条\n1. 第三条")).toBe("近 7 天\n\n平均睡 7 小时，深睡 偏少。\n第一条\n第二条\n第三条");
  });
  it("普通文本原样返回", () => {
    expect(plainText("今天走了 6,000 步。")).toBe("今天走了 6,000 步。");
  });
});
