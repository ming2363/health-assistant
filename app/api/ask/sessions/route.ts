import { requireUser } from "@/lib/server/auth";
import { createSession, listSessions } from "@/lib/server/repo/chat";
import { errorResponse, json } from "@/lib/server/errors";

export async function GET(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ sessions: await listSessions(me.userId) });
  } catch (e) {
    return errorResponse(e);
  }
}

export async function POST(req: Request) {
  try {
    const me = await requireUser(req);
    return json({ id: await createSession(me.userId, "新的对话") }, { status: 201 });
  } catch (e) {
    return errorResponse(e);
  }
}
