import { beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { createCheckup, finishCheckup } from "@/lib/server/repo/checkups";
import { runTool, TOOLS } from "@/lib/server/ask/tools";
import { buildSheets } from "@/lib/server/export";
import { familyView } from "@/lib/server/repo/shares";

const item = (name: string, value: string, ref: string, flag: "high" | "") => ({ category: "血脂", name, value, unit: "mmol/L", refRange: ref, flag });

describe("体检报告接入", () => {
  beforeEach(async () => {
    await resetDb();
    const id = await createCheckup(7, []);
    await finishCheckup(7, id, { reportDate: "2026-10-12", title: "年度体检", org: "", items: [item("总胆固醇", "5.82", "<5.20", "high"), item("高密度脂蛋白", "1.08", ">1.04", "")] });
  });

  it("问答工具只突出异常项", async () => {
    expect(TOOLS.some((t) => t.function.name === "get_checkups")).toBe(true);
    const r = await runTool(7, "get_checkups", "{}");
    expect((r.result as any).latest.abnormal.map((i: any) => i.name)).toEqual(["总胆固醇"]);
    expect(r.ref.href).toBe("/checkup");
  });

  it("导出与家人查看", async () => {
    const [s] = await buildSheets(7, ["checkup"], "2026-01-01", "2026-12-31");
    expect(s!.name).toBe("体检报告");
    expect(s!.rows[0]).toEqual(["2026-10-12", "血脂", "总胆固醇", "5.82", "mmol/L", "<5.20", "↑"]);
    const v = await familyView(7, ["checkup"]);
    expect((v.checkup as any).abnormal).toEqual([{ name: "总胆固醇", value: "5.82", unit: "mmol/L", flag: "high" }]);
  });
});
