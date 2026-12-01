import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { aiChat } from "@/lib/server/toolbox";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

const Out = z.object({ kcalPer100g: z.number().min(0).max(900), proteinPer100g: z.number().min(0).max(100), carbPer100g: z.number().min(0).max(100), fatPer100g: z.number().min(0).max(100) });

// 建菜品时的「估算」按钮：按菜名（可带照片）估算每 100g 营养
export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    const form = await req.formData();
    const name = String(form.get("name") ?? "").trim();
    if (!name) throw new HttpError(400, "INVALID_INPUT");
    const photo = form.get("photo");
    const content: unknown[] = [{ type: "text", text: `家常菜「${name}」按中国常见做法，估算每 100 克的热量(千卡)、蛋白质、碳水、脂肪(克)。只输出 JSON：{"kcalPer100g":数字,"proteinPer100g":数字,"carbPer100g":数字,"fatPer100g":数字}` }];
    if (photo instanceof Blob && photo.size > 0) content.push({ type: "image_url", image_url: { url: `data:${photo.type};base64,${Buffer.from(await photo.arrayBuffer()).toString("base64")}` } });
    const out = await aiChat(me.userId, { purpose: photo instanceof Blob ? "vision" : "text", messages: [{ role: "user", content }], responseFormat: "json", maxTokens: 200 });
    const p = Out.safeParse(JSON.parse(out.content || "{}"));
    if (!p.success) throw new HttpError(502, "AI_BAD_OUTPUT");
    return json(p.data);
  } catch (e) {
    return errorResponse(e);
  }
}
