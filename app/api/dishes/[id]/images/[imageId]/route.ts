import { requireUser } from "@/lib/server/auth";
import { deleteDishImage } from "@/lib/server/repo/dishes";
import { errorResponse } from "@/lib/server/errors";

export async function DELETE(req: Request, { params }: { params: Promise<{ id: string; imageId: string }> }) {
  try {
    const me = await requireUser(req);
    await deleteDishImage(me.userId, Number((await params).imageId));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
