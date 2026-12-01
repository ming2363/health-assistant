import { requireUser } from "@/lib/server/auth";
import { deleteWorkout } from "@/lib/server/repo/manual";
import { errorResponse, HttpError } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string }> }) {
  try {
    const me = await requireUser(req);
    if (!(await deleteWorkout(me.userId, Number((await params).id)))) throw new HttpError(404, "NOT_FOUND");
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
