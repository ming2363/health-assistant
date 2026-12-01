import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { recheckFlag } from "@/lib/server/checkup/flag";
import { mergePages } from "@/lib/server/checkup/recognize";
import { createCheckup, finishCheckup, getCheckup, listCheckups } from "@/lib/server/repo/checkups";
import { POST as upload } from "@/app/api/checkups/route";
import { GET as detail } from "@/app/api/checkups/[id]/route";
import { database } from "@/lib/server/db";

describe("异常复核", () => {
  it.each([
    ["5.82", "<5.20", "high"], ["1.08", ">1.04", ""], ["0.9", ">1.04", "low"], ["452", "208–428", "high"], ["5.4", "3.9-6.1", ""], ["阴性", "阴性", null], ["128/84", "<140/90", null],
  ])("%s 对 %s → %s", (v, r, f) => expect(recheckFlag(v, r)).toBe(f));
});

describe("合并多页", () => {
  it("同名保留第一次，程序复核标记", () => {
    const m = mergePages([
      { reportDate: "2026-10-12", title: "年度体检", org: "体检中心", items: [{ name: "总胆固醇", value: "5.82", unit: "mmol/L", refRange: "<5.20", flag: "" }] },
      { items: [{ name: "总胆固醇", value: "9.9", refRange: "<5.20" }, { name: "尿酸", value: "452", unit: "μmol/L", refRange: "<420" }] },
    ]);
    expect(m.reportDate).toBe("2026-10-12");
    expect(m.items).toEqual([
      { category: "", name: "总胆固醇", value: "5.82", unit: "mmol/L", refRange: "<5.20", flag: "high" },
      { category: "", name: "尿酸", value: "452", unit: "μmol/L", refRange: "<420", flag: "high" },
    ]);
  });
});

describe("体检报告仓储与接口", () => {
  let close: () => Promise<void>;
  beforeEach(resetDb);
  afterEach(() => close?.());

  it("与上一份报告同名指标对比", async () => {
    const a = await createCheckup(7, []);
    await finishCheckup(7, a, { reportDate: "2025-10-08", title: "年度体检", org: "", items: [{ category: "", name: "尿酸", value: "431", unit: "μmol/L", refRange: "<420", flag: "high" }] });
    const b = await createCheckup(7, []);
    await finishCheckup(7, b, { reportDate: "2026-10-12", title: "年度体检", org: "", items: [{ category: "", name: "尿酸", value: "452", unit: "μmol/L", refRange: "<420", flag: "high" }] });
    expect((await getCheckup(7, b))!.items[0]).toMatchObject({ name: "尿酸", value: "452", prev: "431" });
    expect((await listCheckups(7)).map((c) => c.reportDate)).toEqual(["2026-10-12", "2025-10-08"]);
    expect(await getCheckup(8, b)).toBeNull();
  });

  it("上传后后台识别，轮询到完成", async () => {
    close = (await startFakeToolbox({ users: { t: { userId: 7, username: "zm", nickname: "张明", role: "user" } }, chat: () => ({ content: JSON.stringify({ reportDate: "2026-10-12", title: "年度体检", items: [{ name: "甘油三酯", value: "1.96", unit: "mmol/L", refRange: "<1.70" }] }) }) })).close;
    const form = new FormData();
    form.append("pages", new Blob([Buffer.from([0xff, 0xd8, 0xff, 0xd9])], { type: "image/jpeg" }), "p1.jpg");
    const res = await upload(new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: form }));
    expect(res.status).toBe(202);
    const { id } = await res.json();
    let c: any;
    for (let i = 0; i < 20; i++) {
      c = (await (await detail(new Request("http://x", { headers: { cookie: "tb_session=t" } }), { params: Promise.resolve({ id: String(id) }) })).json()).checkup;
      if (c.status !== "recognizing") break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(c.status).toBe("done");
    expect(c.items[0]).toMatchObject({ name: "甘油三酯", flag: "high" });
  });

  it("识别中超过 15 分钟的报告，查询时改为失败", async () => {
    const id = await createCheckup(7, []);
    await database().query("UPDATE checkups SET created_at = NOW() - INTERVAL 20 MINUTE WHERE id = ?", [id]);
    expect((await listCheckups(7))[0]!.status).toBe("failed");
    expect((await getCheckup(7, id))!.status).toBe("failed");
    // 未超时的仍保持识别中
    const fresh = await createCheckup(7, []);
    expect((await getCheckup(7, fresh))!.status).toBe("recognizing");
  });
});
