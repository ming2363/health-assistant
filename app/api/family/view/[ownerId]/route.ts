import { requireUser } from "@/lib/server/auth";
import { familyView, shareFor } from "@/lib/server/repo/shares";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

export async function GET(req: Request, { params }: { params: Promise<{ ownerId: string }> }) {
  try {
    const me = await requireUser(req);
    const s = await shareFor(Number((await params).ownerId), me.userId);
    if (!s) throw new HttpError(404, "NOT_FOUND");
    return json(await familyView(s.ownerId, s.scopes));
  } catch (e) {
    return errorResponse(e);
  }
}
