import { requireUser } from "@/lib/server/auth";
import { getDraft, setDraftStatus } from "@/lib/server/ask/drafts";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    const id = Number((await params).id);
    const d = await getDraft(me.userId, id);
    if (!d) throw new HttpError(404, "NOT_FOUND");
    if (d.status !== "pending") throw new HttpError(409, "DRAFT_RESOLVED");
    await setDraftStatus(me.userId, id, "cancelled");
    return json({ status: "cancelled" });
  } catch (e) {
    return errorResponse(e);
  }
}
