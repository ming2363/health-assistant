import { z } from "zod";
import { aiChat } from "../toolbox";
import { HttpError } from "../errors";
import { imageDataUrl } from "../storage";
import { recheckFlag } from "./flag";

export const PageOut = z.object({
  reportDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  title: z.string().max(32).optional(),
  org: z.string().max(64).optional(),
  items: z.array(z.object({
    category: z.string().max(32).optional(), name: z.string().min(1).max(48), value: z.string().min(1).max(32),
    unit: z.string().max(16).optional(), refRange: z.string().max(48).optional(), flag: z.enum(["high", "low", ""]).optional(),
  })).max(120),
});
export type PageOut = z.infer<typeof PageOut>;
export type CheckupItem = { category: string; name: string; value: string; unit: string; refRange: string; flag: "high" | "low" | "" };

const PROMPT = `这是一页体检报告。逐行提取检验 / 检查指标，只输出 JSON：
{"reportDate":"YYYY-MM-DD（体检日期，没有则省略）","title":"报告名称","org":"体检机构","items":[{"category":"所属项目如血脂","name":"指标名","value":"结果原文","unit":"单位","refRange":"参考范围原文","flag":"high|low|空串"}]}
规则：结果和参考范围按原文抄写，不换算；报告上有 ↑ 或 H 标记为 high，↓ 或 L 为 low；医生总结、建议文字不提取；本页没有指标时 items 为空数组。`;

export async function recognizePage(userId: number, imagePath: string): Promise<PageOut> {
  const out = await aiChat(userId, {
    purpose: "vision", responseFormat: "json", maxTokens: 4000,
    messages: [{ role: "user", content: [{ type: "text", text: PROMPT }, { type: "image_url", image_url: { url: await imageDataUrl(userId, imagePath) } }] }],
  });
  try {
    return PageOut.parse(JSON.parse(out.content));
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}

export function mergePages(pages: PageOut[]) {
  const seen = new Set<string>();
  const items: CheckupItem[] = [];
  for (const p of pages) {
    for (const i of p.items) {
      if (seen.has(i.name)) continue;
      seen.add(i.name);
      const ref = i.refRange ?? "";
      items.push({ category: i.category ?? "", name: i.name, value: i.value, unit: i.unit ?? "", refRange: ref, flag: recheckFlag(i.value, ref) ?? i.flag ?? "" });
    }
  }
  return {
    reportDate: pages.find((p) => p.reportDate)?.reportDate ?? null,
    title: pages.find((p) => p.title)?.title ?? "体检报告",
    org: pages.find((p) => p.org)?.org ?? "",
    items,
  };
}
