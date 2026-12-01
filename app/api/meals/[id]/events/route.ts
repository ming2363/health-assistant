import { requireUser } from "@/lib/server/auth";
import { getMeal } from "@/lib/server/repo/meals";
import { eventResponse } from "@/lib/server/recognize/stream";
import { errorResponse, HttpError } from "@/lib/server/errors";
import { replayOf } from "../../recognize/route";

// 刷新页面后接着看：识别进行中走事件总线，已结束时从 recognize_log 拼出事件发完即关
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const meal = await getMeal(me.userId, Number((await params).id));
    if (!meal) throw new HttpError(404, "NOT_FOUND");
    return eventResponse(meal.id, () => replayOf(meal));
  } catch (e) {
    return errorResponse(e);
  }
}
