import { unzipSync, strFromU8 } from "fflate";
import ExcelJS from "exceljs";
import { readDocument } from "../storage";
import { HttpError } from "../errors";

// 单个文件提取文本的上限：超出截断，防止撑爆模型上下文
const CAP = 20000;

// Office 的 XML 正文：段落结束转换行，去掉标签并还原实体
function xmlText(xml: string, paraTag: string): string {
  return xml
    .replace(new RegExp(`</${paraTag}>`, "g"), "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

async function xlsxText(buf: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const lines: string[] = [];
  wb.eachSheet((ws) => {
    lines.push(`【${ws.name}】`);
    ws.eachRow((row) => {
      const cells: string[] = [];
      row.eachCell({ includeEmpty: true }, (c) => cells.push(c.text ?? ""));
      lines.push(cells.join(" | "));
    });
  });
  return lines.join("\n").trim();
}

// 读取附件文件并提取纯文本：txt 类直接解码，docx/pptx 解 zip 取正文 XML，xlsx 用 exceljs
export async function extractFileText(userId: number, rel: string): Promise<string> {
  const buf = await readDocument(userId, rel);
  if (!buf) throw new HttpError(404, "NOT_FOUND");
  const ext = rel.split(".").pop() ?? "";
  let text: string;
  try {
    if (ext === "docx") {
      const xml = unzipSync(buf)["word/document.xml"];
      if (!xml) throw new Error("no document.xml");
      text = xmlText(strFromU8(xml), "w:p");
    } else if (ext === "pptx") {
      const zip = unzipSync(buf);
      const slides = Object.keys(zip).filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k))
        .sort((a, b) => Number(a.match(/\d+/)![0]) - Number(b.match(/\d+/)![0]));
      text = slides.map((k) => xmlText(strFromU8(zip[k]!), "a:p")).filter(Boolean).join("\n\n");
    } else if (ext === "xlsx") {
      text = await xlsxText(buf);
    } else {
      text = buf.toString("utf8").trim();
    }
  } catch {
    throw new HttpError(422, "FILE_UNREADABLE");
  }
  if (!text) throw new HttpError(422, "FILE_UNREADABLE");
  return text.length > CAP ? `${text.slice(0, CAP)}\n…（内容过长，已截断）` : text;
}
