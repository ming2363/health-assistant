import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { zipSync, strToU8 } from "fflate";
import ExcelJS from "exceljs";
import { resetDb } from "./helpers/db";
import { startFakeToolbox } from "./helpers/fake-toolbox";
import { saveFile } from "@/lib/server/storage";
import { extractFileText } from "@/lib/server/ask/files";
import { POST as createSessionApi } from "@/app/api/ask/sessions/route";
import { GET as getSessionApi } from "@/app/api/ask/sessions/[id]/route";
import { POST as ask } from "@/app/api/ask/sessions/[id]/messages/route";
import { POST as upload } from "@/app/api/ask/files/route";

const ME = { userId: 7, username: "zm", nickname: "张明", role: "user" as const };
const req = (tok: string, m: string, body?: unknown) => new Request("http://x", { method: m, headers: { cookie: `tb_session=${tok}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });
const params = (id: number) => ({ params: Promise.resolve({ id: String(id) }) });
const uploadReq = (files: Array<[string, Blob]>) => {
  const fd = new FormData();
  for (const [name, blob] of files) fd.append("file", blob, name);
  return new Request("http://x", { method: "POST", headers: { cookie: "tb_session=t" }, body: fd });
};
const docx = (paras: string[]) => new Blob([zipSync({ "word/document.xml": strToU8(`<w:document><w:body>${paras.map((p) => `<w:p><w:r><w:t>${p}</w:t></w:r></w:p>`).join("")}</w:body></w:document>`) })]);
const pptx = (slides: string[][]) => new Blob([zipSync(Object.fromEntries(slides.map((ps, i) => [`ppt/slides/slide${i + 1}.xml`, strToU8(`<p:sld><a:p>${ps.map((t) => `<a:r><a:t>${t}</a:t></a:r>`).join("")}</a:p></p:sld>`)])))]);

let close: () => Promise<void>;
beforeEach(resetDb);
afterEach(() => close?.());

describe("附件上传", () => {
  it("txt 上传返回路径与文件名；exe 与空文件拒绝", async () => {
    close = (await startFakeToolbox({ users: { t: ME } })).close;
    const r = await (await upload(uploadReq([["对话导出.txt", new Blob(["体重 75.6kg"], { type: "text/plain" })]]))).json();
    expect(r.files[0].name).toBe("对话导出.txt");
    expect(r.files[0].p).toMatch(/^7\//);
    expect((await upload(uploadReq([["a.exe", new Blob(["x"])]]))).status).toBe(400);
    expect((await upload(uploadReq([["a.txt", new Blob([])]]))).status).toBe(400);
  });
});

describe("文件文本提取", () => {
  it("txt/docx/pptx/xlsx 都能提出正文", async () => {
    close = (await startFakeToolbox({})).close;
    const txt = await saveFile(7, new Blob(["2026-12-07 体重 75.6kg"]), "txt");
    expect(await extractFileText(7, txt)).toContain("75.6");
    const dx = await saveFile(7, docx(["第一段：体重 75.6kg", "第二段：体脂 24.4%"]), "docx");
    const dtext = await extractFileText(7, dx);
    expect(dtext).toContain("体重 75.6kg");
    expect(dtext).toContain("体脂 24.4%");
    expect(dtext.split("\n").length).toBeGreaterThanOrEqual(2);
    const px = await saveFile(7, pptx([["体检小结"], ["血压 128/82"]]), "pptx");
    expect(await extractFileText(7, px)).toContain("血压 128/82");
    const wb = new ExcelJS.Workbook();
    const ws = wb.addWorksheet("记录");
    ws.addRow(["日期", "体重"]);
    ws.addRow(["2026-12-07", 75.6]);
    const xx = await saveFile(7, new Blob([await wb.xlsx.writeBuffer()]), "xlsx");
    const xtext = await extractFileText(7, xx);
    expect(xtext).toContain("记录");
    expect(xtext).toContain("75.6");
  });

  it("损坏的 docx 与空内容报不可读；他人路径读不到", async () => {
    close = (await startFakeToolbox({})).close;
    const bad = await saveFile(7, new Blob(["不是zip"]), "docx");
    await expect(extractFileText(7, bad)).rejects.toMatchObject({ status: 422 });
    const empty = await saveFile(7, new Blob(["   "]), "txt");
    await expect(extractFileText(7, empty)).rejects.toMatchObject({ status: 422 });
    const mine = await saveFile(7, new Blob(["x"]), "txt");
    await expect(extractFileText(8, mine)).rejects.toMatchObject({ status: 404 });
  });
});

describe("问答带文件提问", () => {
  it("文件内容交给文字模型并提示出草稿，文件随消息保存", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({
      users: { t: ME },
      stream: (body) => { seen.push(body); return [JSON.stringify({ choices: [{ delta: { content: "文件里有体重记录，已整理成草稿请确认。" } }] })]; },
    })).close;
    const p = await saveFile(7, new Blob(["2026-12-07 体重 75.6kg，体脂 24.4%"]), "txt");
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "帮我分析文件里的健康数据", files: [{ p, name: "对话导出.txt" }] }), params(id))).text();
    expect(text).toContain("读取文件：对话导出.txt");
    expect(text).toContain("event: done");
    const userMsg = seen[0].messages.at(-1).content as string;
    expect(userMsg).toContain("75.6");
    expect(userMsg).toContain("整理成草稿请用户确认");
    const { messages } = await (await getSessionApi(req("t", "GET"), params(id))).json();
    expect(messages[0].files).toEqual([{ p, name: "对话导出.txt" }]);
  });

  it("读不出内容时如实告知并继续回答；他人文件路径拒绝", async () => {
    const seen: any[] = [];
    close = (await startFakeToolbox({
      users: { t: ME },
      stream: (body) => { seen.push(body); return [JSON.stringify({ choices: [{ delta: { content: "这个文件读不出来。" } }] })]; },
    })).close;
    const bad = await saveFile(7, new Blob(["坏文件"]), "docx");
    const { id } = await (await createSessionApi(req("t", "POST"))).json();
    const text = await (await ask(req("t", "POST", { text: "看看这个文件", files: [{ p: bad, name: "坏.docx" }] }), params(id))).text();
    expect(text).toContain("event: done");
    expect(seen[0].messages.at(-1).content).toContain("无法读取内容");
    const other = await saveFile(8, new Blob(["x"]), "txt");
    expect((await ask(req("t", "POST", { text: "x", files: [{ p: other, name: "a.txt" }] }), params(id))).status).toBe(400);
  });
});
