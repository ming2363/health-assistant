import { z } from "zod";
import { requireUser } from "@/lib/server/auth";
import { ownsSession } from "@/lib/server/repo/chat";
import { runAsk } from "@/lib/server/ask/run";
import { askSseResponse, startAskRun } from "@/lib/server/ask/bus";
import { errorResponse, HttpError } from "@/lib/server/errors";
import { MAX_ASK_FILES, MAX_ASK_IMAGES } from "@/lib/ask-limits";

const Body = z.object({
  // 支持粘贴其他 AI 的对话记录来提取数据
  text: z.string().trim().min(1).max(8000),
  model: z.string().min(1).max(64).optional(),
  thinking: z.enum(["off", "low", "medium", "high"]).default("off"),
  images: z.array(z.string().min(1).max(200)).max(MAX_ASK_IMAGES).optional(),
  files: z.array(z.object({ p: z.string().min(1).max(200), name: z.string().min(1).max(200) })).max(MAX_ASK_FILES).optional(),
  // 重试：沿用会话里最后一条用户消息，不重复落库
  retry: z.boolean().optional(),
});

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    if (!(await ownsSession(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    const p = Body.safeParse(await req.json().catch(() => ({})));
    if (!p.success) throw new HttpError(400, "INVALID_INPUT");
    // 图片/文件路径必须属于本人（保存时以用户 id 开头），防止引用他人附件
    const badPath = (p: string) => !p.startsWith(`${me.userId}/`) || p.split("/").some((s) => s === ".." || s === "");
    if (p.data.images?.some(badPath) || p.data.files?.some((f) => badPath(f.p))) throw new HttpError(400, "INVALID_INPUT");
    // 后台运行 + SSE 订阅：客户端断开不中止回答；同会话已在运行时返回 409，客户端改走续传接口
    if (!startAskRun(id, (emit) => runAsk(me.userId, id, p.data.text, p.data.model, p.data.thinking, p.data.images, p.data.files, p.data.retry ?? false, emit))) throw new HttpError(409, "ASK_BUSY");
    return askSseResponse(id);
  } catch (e) {
    return errorResponse(e);
  }
}
