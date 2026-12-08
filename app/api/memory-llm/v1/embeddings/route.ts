import { aiEmbed } from "@/lib/server/toolbox";
import { env } from "@/lib/server/env";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

// Mem0 用的 OpenAI 兼容向量接口：转百宝箱网关 embed
export async function POST(req: Request) {
  try {
    const e = env();
    if (!e.MEMORY_SECRET || !e.MEMORY_USER_ID || req.headers.get("authorization") !== `Bearer ${e.MEMORY_SECRET}`) throw new HttpError(401, "UNAUTHORIZED");
    const body = await req.json();
    const input = typeof body.input === "string" ? [body.input] : Array.isArray(body.input) ? body.input : null;
    if (!input?.length || input.some((t: unknown) => typeof t !== "string")) throw new HttpError(400, "INVALID_INPUT");
    const vectors = await aiEmbed(e.MEMORY_USER_ID, input.map((text: string) => ({ text })));
    return json({ object: "list", model: typeof body.model === "string" ? body.model : "qwen3-vl-embedding", data: vectors.map((embedding, index) => ({ object: "embedding", index, embedding })) });
  } catch (e) {
    return errorResponse(e);
  }
}
