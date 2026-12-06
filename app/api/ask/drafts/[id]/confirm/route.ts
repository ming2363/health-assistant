import { requireUser } from "@/lib/server/auth";
import { applyDraft, getDraft, parseOps, setDraftStatus } from "@/lib/server/ask/drafts";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

// 确认草稿：客户端可带编辑后的 ops，服务端重新校验后落库
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const d = await getDraft(me.userId, id);
    if (!d) throw new HttpError(404, "NOT_FOUND");
    if (d.status !== "pending") throw new HttpError(409, "DRAFT_RESOLVED");
    const body = await req.json().catch(() => ({}));
    const ops = parseOps(body?.ops ?? d.ops);
    await applyDraft(me.userId, ops);
    await setDraftStatus(me.userId, id, "confirmed");
    return json({ status: "confirmed", count: ops.length });
  } catch (e) {
    return errorResponse(e);
  }
}
