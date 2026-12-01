import { z } from "zod";
import { aiChat } from "./toolbox";
import { HttpError } from "./errors";
import { buildHealthSnapshot } from "./ask/tools";
import type { AdviceItem } from "./repo/advice";

const Out = z.object({ items: z.array(z.object({ title: z.string().min(2).max(20), detail: z.string().min(4).max(120) })).min(3).max(5) });

export async function generateAdvice(userId: number, date: string): Promise<AdviceItem[]> {
  const snap = await buildHealthSnapshot(userId, date);
  const out = await aiChat(userId, {
    purpose: "text", responseFormat: "json", maxTokens: 800,
    messages: [
      { role: "system", content: "你是用户的私人健康顾问。根据数据给 3–5 条建议：每条一个短标题（不超过 12 个字）和一句具体说明（引用数据里的数字，告诉他下一步做什么）。语气平实，不说空话，不用感叹号。指标明显异常时直接建议就医。只输出 JSON：{\"items\":[{\"title\":\"\",\"detail\":\"\"}]}" },
      { role: "user", content: `我的数据：${JSON.stringify(snap)}` },
    ],
  });
  try {
    return Out.parse(JSON.parse(out.content)).items;
  } catch {
    throw new HttpError(502, "AI_BAD_OUTPUT");
  }
}
