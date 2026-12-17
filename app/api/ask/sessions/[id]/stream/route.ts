import { requireUser } from "@/lib/server/auth";
import { ownsSession } from "@/lib/server/repo/chat";
import { askSseResponse } from "@/lib/server/ask/bus";
import { errorResponse, HttpError } from "@/lib/server/errors";

// 回到前台续传：重放本次运行已发事件并接着直播；没有进行中/刚结束的运行时返回 idle，客户端改读数据库
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    if (!(await ownsSession(me.userId, id))) throw new HttpError(404, "NOT_FOUND");
    return askSseResponse(id);
  } catch (e) {
    return errorResponse(e);
  }
}
