import { aiChat } from "@/lib/server/toolbox";
import { env } from "@/lib/server/env";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

// Mem0 用的 OpenAI 兼容接口：转百宝箱网关，记账归专用服务账号
export async function POST(req: Request) {
  try {
    const e = env();
    if (!e.MEMORY_SECRET || !e.MEMORY_USER_ID || req.headers.get("authorization") !== `Bearer ${e.MEMORY_SECRET}`) throw new HttpError(401, "UNAUTHORIZED");
    const body = await req.json();
    const messages = Array.isArray(body.messages) ? body.messages : [];
    if (!messages.length) throw new HttpError(400, "INVALID_INPUT");
    const r = await aiChat(e.MEMORY_USER_ID, {
      purpose: "text",
      model: typeof body.model === "string" ? body.model : undefined,
      messages,
      responseFormat: body.response_format?.type === "json_object" ? "json" : "text",
      maxTokens: typeof body.max_tokens === "number" ? body.max_tokens : undefined,
    });
    return json({ id: "chatcmpl-memory", object: "chat.completion", created: Math.floor(Date.now() / 1000), model: r.model, choices: [{ index: 0, message: { role: "assistant", content: r.content }, finish_reason: "stop" }] });
  } catch (e) {
    return errorResponse(e);
  }
}
