import { requireUser } from "@/lib/server/auth";
import { deleteSession, getMessages } from "@/lib/server/repo/chat";
import { errorResponse, HttpError, json } from "@/lib/server/errors";

type Ctx = { params: Promise<{ id: string }> };

export async function GET(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    const messages = await getMessages(me.userId, Number((await params).id));
    if (!messages) throw new HttpError(404, "NOT_FOUND");
    return json({ messages });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function DELETE(req: Request, { params }: Ctx) {
  try {
    const me = await requireUser(req);
    await deleteSession(me.userId, Number((await params).id));
    return new Response(null, { status: 204 });
  } catch (e) {
    return errorResponse(e);
  }
}
