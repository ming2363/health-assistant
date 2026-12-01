import { requireUser } from "@/lib/server/auth";
import { loadToday } from "@/lib/server/today";
import { errorResponse, json } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json(await loadToday(me.userId));
  } catch (e) {
    return errorResponse(e);
  }
}
